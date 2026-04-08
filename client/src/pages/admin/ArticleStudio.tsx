import { useState, useEffect, useCallback, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { 
  ArrowLeft, Save, Eye, Send, Smartphone, Tablet, Monitor,
  ChevronDown, ChevronRight, Image, FileText, Tag, Link2,
  Sparkles, Search, BarChart3, Type, AlignLeft,
  Plus, Wand2, RefreshCw, Undo, Redo, History, Trash2, Calendar,
  Check, X, AlertCircle, Clock, ExternalLink, Settings,
  Heading1, Heading2, Heading3, Pilcrow, Quote, List, ListOrdered,
  Minus, ImageIcon, MessageSquare, ListCollapse, Megaphone,
  PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen,
  Globe, Share2, Target, Maximize, Minimize, Keyboard, Table2, Play,
  Columns2, Columns3, LayoutTemplate, GalleryVertical
} from "lucide-react";
import { SEOScorePanel } from "@/components/admin/SEOScorePanel";
import { ArticleAIPanel } from "@/components/admin/ArticleAIPanel";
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
import { RichTextEditor, RichTextEditorHandle } from "@/components/RichTextEditor";
import { CommandChat } from "@/components/admin/CommandChat";
import { blockPatterns } from "@/components/editor-widgets/BlockPatterns";
import { createColumnsContent } from "@/components/editor-widgets/ColumnsWidget";
import type { Category, ArticleVersion } from "@shared/schema";
import { PexelsPanel } from "@/components/admin/PexelsPanel";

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

type RightTab = "seo" | "metadata" | "settings" | "scores" | "ai";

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
  
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  
  const [showLeftPanel, setShowLeftPanel] = useState(false);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [rightTab, setRightTab] = useState<RightTab>("seo");
  const [showCopilot, setShowCopilot] = useState(false);
  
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

  useEffect(() => { handleSaveRef.current = handleSave; }, [handleSave]);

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
        queryClient.invalidateQueries({ queryKey: ["/api/media"] });
        toast({ title: "Bilde generert", description: "Nytt bilde er lagt til." });
      }
    } catch (error) {
      toast({ title: "Info", description: "AI-bildegenerering er ikke tilgjengelig ennå." });
    } finally {
      setIsGeneratingImage(false);
      setAiImagePrompt("");
    }
  };

  const handleAutoGenerateImages = async (force = false) => {
    if (!article?.id) {
      toast({ title: "Lagre først", description: "Artikkelen må lagres før bilder kan genereres automatisk." });
      return;
    }
    setIsAutoGeneratingImages(true);
    try {
      const url = force
        ? `/api/articles/${article.id}/generate-images?force=true`
        : `/api/articles/${article.id}/generate-images`;
      const response = await apiRequest("POST", url);
      const result = await response.json();
      if (result.featuredImageUrl) {
        setFeaturedImageUrl(result.featuredImageUrl);
      }
      if (result.featuredImageAlt) {
        setFeaturedImageAlt(result.featuredImageAlt);
      }
      if (result.content && force) {
        setContent(result.content);
        const editor = editorRef.current?.getEditor();
        if (editor) {
          editor.commands.setContent(result.content);
        }
      }
      if (result.imageStatus === "complete") {
        toast({ title: force ? "Bilder regenerert" : "Bilder generert", description: "Hovedbilde og innholdsbilder er lagt til." });
      } else if (result.imageStatus === "partial") {
        toast({ title: "Delvis generert", description: result.warnings?.join(". ") || "Noen bilder kunne ikke genereres." });
      } else {
        toast({ title: "Bildegenerering feilet", description: result.warnings?.join(". ") || "Kunne ikke generere bilder.", variant: "destructive" });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/articles"] });
      queryClient.invalidateQueries({ queryKey: ["/api/media"] });
    } catch (error) {
      toast({ title: "Feil", description: "Kunne ikke generere bilder.", variant: "destructive" });
    } finally {
      setIsAutoGeneratingImages(false);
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

  const handleEnhanceLinks = async () => {
    if (!article?.id) {
      toast({ title: "Lagre først", description: "Artikkelen må lagres før du kan forbedre lenker.", variant: "destructive" });
      return;
    }
    setIsEnhancingLinks(true);
    try {
      const response = await apiRequest("POST", `/api/articles/${article.id}/enhance-links`, { content });
      const result = await response.json();
      if (result.content) {
        setContent(result.content);
        const editor = editorRef.current?.getEditor();
        if (editor) {
          editor.commands.setContent(result.content);
        }
      }
      const parts: string[] = [];
      if (result.internalAdded > 0) parts.push(`${result.internalAdded} interne`);
      if (result.externalAdded > 0) parts.push(`${result.externalAdded} eksterne`);
      if (parts.length > 0) {
        toast({ title: "Lenker lagt til", description: `Lagt til ${parts.join(" og ")} lenker. Totalt: ${result.internalLinks} interne, ${result.externalLinks} eksterne.` });
      } else {
        toast({ title: "Ingen nye lenker", description: `Artikkelen har allerede ${result.internalLinks} interne og ${result.externalLinks} eksterne lenker.` });
      }
      if (result.warnings?.length > 0) {
        toast({ title: "Advarsler", description: result.warnings.join(". "), variant: "destructive" });
      }
    } catch (error) {
      toast({ title: "Feil", description: "Kunne ikke forbedre lenker.", variant: "destructive" });
    } finally {
      setIsEnhancingLinks(false);
    }
  };

  const handleInsertLink = (url: string, anchor: string) => {
    const editor = editorRef.current?.getEditor();
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const hasSelection = from !== to;
    if (hasSelection) {
      editor.chain().focus().setLink({ href: url }).run();
    } else {
      editor.chain().focus().insertContent(`<a href="${url}">${anchor}</a> `).run();
    }
    toast({ title: "Lenke satt inn", description: anchor });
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

  const paginatedMedia = mediaAssets.slice(mediaPage * MEDIA_PER_PAGE, (mediaPage + 1) * MEDIA_PER_PAGE);
  const totalMediaPages = Math.ceil(mediaAssets.length / MEDIA_PER_PAGE);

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

  const wordCount = content.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(w => w.length > 0).length;

  return (
    <div className="fixed inset-0 z-50 bg-stone-100 flex flex-col">
      {/* Top Bar */}
      <AnimatePresence>
      {!focusMode && (
      <motion.div
        initial={{ height: 48, opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        transition={{ duration: 0.2 }}
      >
      <div className="h-12 bg-[#1C1C1C] text-white flex items-center justify-between px-3 shrink-0">
        <div className="flex items-center gap-2">
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={onClose}
            className="text-white hover:bg-white/10 h-8 px-2"
            data-testid="button-back-to-articles"
          >
            <ArrowLeft size={16} className="mr-1" />
            <span className="text-sm">Tilbake</span>
          </Button>
          
          <div className="w-px h-5 bg-white/20" />

          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-28 h-8 bg-white/10 border-white/20 text-white text-xs" data-testid="select-status">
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

          <div className="flex items-center gap-0.5 ml-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleUndo}
              disabled={historyIndex <= 0}
              className="text-white hover:bg-white/10 h-8 w-8 p-0"
              data-testid="button-undo"
              title="Angre"
            >
              <Undo size={14} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRedo}
              disabled={historyIndex >= contentHistory.length - 1}
              className="text-white hover:bg-white/10 h-8 w-8 p-0"
              data-testid="button-redo"
              title="Gjør om"
            >
              <Redo size={14} />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-stone-500">
          {hasUnsavedChanges && <span className="text-yellow-400 text-xs">Ulagret</span>}
          {lastSaved && (
            <span className="text-xs">Lagret {lastSaved.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}</span>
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
            title={showLeftPanel ? "Skjul blokker" : "Vis blokker"}
          >
            {showLeftPanel ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowRightPanel(!showRightPanel)}
            className="text-white hover:bg-white/10 h-8 w-8 p-0"
            title={showRightPanel ? "Skjul panel" : "Vis panel"}
          >
            {showRightPanel ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </Button>

          <div className="w-px h-5 bg-white/20" />

          {article?.id && (
            <Button 
              variant="ghost" 
              size="sm"
              className="text-red-400 hover:bg-red-500/10 hover:text-red-300 h-8 w-8 p-0"
              onClick={() => setShowDeleteDialog(true)}
              data-testid="button-delete-article"
            >
              <Trash2 size={14} />
            </Button>
          )}
          
          <Button 
            variant="ghost" 
            size="sm"
            className="text-white hover:bg-white/10 h-8 px-2 text-xs"
            onClick={() => {
              if (status === "published" || article?.id) {
                window.open(`/${slug}`, "_blank");
              } else {
                toast({ title: "Ikke tilgjengelig", description: "Lagre artikkelen først for å forhåndsvise." });
              }
            }}
            data-testid="button-preview"
          >
            <Eye size={14} className="mr-1" />
            Vis
          </Button>
          
          <Button 
            variant="outline" 
            size="sm"
            onClick={() => handleSave()}
            disabled={isSaving}
            className="border-white/20 text-white hover:bg-white/10 h-8 px-3 text-xs"
            data-testid="button-save-draft"
          >
            <Save size={14} className="mr-1" />
            Lagre
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setShowScheduleDialog(true)}
            className="border-white/20 text-white hover:bg-white/10 h-8 w-8 p-0"
            data-testid="button-schedule"
            title="Planlegg"
          >
            <Calendar size={14} />
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setFocusMode(!focusMode)}
            className={`border-white/20 text-white hover:bg-white/10 h-8 w-8 p-0 ${focusMode ? "bg-[#D4AF37]/20 border-[#D4AF37]" : ""}`}
            data-testid="button-focus-mode"
            title="Fokus-modus (Ctrl+Shift+F)"
          >
            {focusMode ? <Minimize size={14} /> : <Maximize size={14} />}
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setShowKeyboardHelp(true)}
            className="border-white/20 text-white hover:bg-white/10 h-8 w-8 p-0"
            data-testid="button-keyboard-help"
            title="Tastatursnarveier"
          >
            <Keyboard size={14} />
          </Button>

          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setShowCopilot(!showCopilot)}
            className={`border-white/20 text-white hover:bg-white/10 h-8 w-8 p-0 ${showCopilot ? "bg-[#D4AF37]/20 border-[#D4AF37]" : ""}`}
            data-testid="button-toggle-copilot"
            title="AI Copilot"
          >
            <Sparkles size={14} />
          </Button>
          
          <Button 
            size="sm"
            onClick={() => handleSave("published")}
            disabled={isSaving}
            className="bg-[#D4AF37] hover:bg-[#C4A030] text-black h-8 px-3 text-xs font-medium"
            data-testid="button-publish"
          >
            <Send size={14} className="mr-1" />
            Publiser
          </Button>
        </div>
      </div>
      </motion.div>
      )}
      </AnimatePresence>

      {/* Focus mode top bar */}
      {focusMode && (
        <div className="h-10 bg-white border-b border-stone-100 flex items-center justify-between px-4 shrink-0">
          <button onClick={() => setFocusMode(false)} className="text-xs text-stone-400 hover:text-stone-600 transition-colors flex items-center gap-1" data-testid="button-exit-focus">
            <Minimize size={12} />
            Avslutt fokus (Esc)
          </button>
          <div className="flex items-center gap-3 text-xs text-stone-400">
            <span>{wordCount} ord</span>
            <span>{Math.max(1, Math.ceil(wordCount / 200))} min lesing</span>
            {hasUnsavedChanges && <span className="text-yellow-500">Ulagret</span>}
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => handleSave()} disabled={isSaving} className="h-7 px-2 text-xs text-stone-500">
              <Save size={12} className="mr-1" />Lagre
            </Button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel - Block Inserter */}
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
                            className="flex flex-col items-center gap-1 p-2.5 rounded-lg hover:bg-stone-50 text-stone-600 hover:text-stone-900 transition-colors border border-transparent hover:border-stone-200"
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
                        {paginatedMedia.slice(0, 9).map((asset: any) => (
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
                        className="w-full flex items-start gap-2.5 p-2.5 rounded-lg hover:bg-stone-50 text-left transition-colors border border-transparent hover:border-stone-200 group"
                        data-testid={`button-pattern-${pattern.id}`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-stone-100 group-hover:bg-[#D4AF37]/10 flex items-center justify-center shrink-0">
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

        {/* Center - Article Editor */}
        <main className={`flex-1 bg-stone-100 flex flex-col overflow-hidden transition-all ${focusMode ? "bg-white" : ""}`}>
          <div className="flex-1 overflow-y-auto">
            <div className={`mx-auto py-8 px-6 transition-all ${focusMode ? "max-w-2xl" : "max-w-3xl"}`}>
              <article className="bg-white border border-stone-200 overflow-hidden">
                <div className="p-8 sm:p-12 text-[#1C1C1C]" style={{ color: '#1C1C1C' }}>
                  {/* Category Badge */}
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

                  {/* Editable Title */}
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
                        className="text-4xl font-serif font-bold text-[#1C1C1C] cursor-text hover:bg-stone-50 rounded-lg px-3 -mx-3 py-2 transition-colors leading-tight"
                        onClick={() => setEditingField("title")}
                      >
                        {title || <span className="text-stone-500">Klikk for å skrive tittel...</span>}
                      </h1>
                    )}
                  </div>

                  {/* Metadata line */}
                  <div className="flex items-center gap-4 text-sm text-stone-500 mb-6 pb-6 border-b border-stone-100">
                    <span className="flex items-center gap-1">
                      <Clock size={13} />
                      {new Date().toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" })}
                    </span>
                    <span>
                      {Math.max(1, Math.ceil(content.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(w => w.length > 0).length / 200))} min lesing
                    </span>
                  </div>

                  {/* Editable Excerpt */}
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
                        className="text-xl text-stone-600 cursor-text hover:bg-stone-50 rounded-lg px-3 -mx-3 py-2 transition-colors leading-relaxed font-serif italic"
                        onClick={() => setEditingField("excerpt")}
                      >
                        {excerpt || <span className="text-stone-500 not-italic">Klikk for å skrive ingress...</span>}
                      </p>
                    )}
                  </div>

                  {/* Featured Image */}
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
                        {article?.id && (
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

                  {/* Content - Inline TipTap Editor */}
                  <div data-testid="input-live-content">
                    <RichTextEditor
                      ref={editorRef}
                      content={content}
                      onChange={handleContentChange}
                      placeholder="Begynn å skrive artikkelinnhold her... Bruk / for blokk-meny"
                      inline={true}
                      articleId={article?.id}
                    />
                  </div>
                </div>
              </article>
            </div>
          </div>
        </main>

        {/* Right Panel - Tabs */}
        <AnimatePresence>
          {showRightPanel && !focusMode && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 280, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="bg-white border-l border-stone-200 flex flex-col overflow-hidden shrink-0"
            >
              {/* Tab Headers */}
              <div className="flex border-b border-stone-200 shrink-0">
                {([
                  { id: "seo" as RightTab, label: "SEO", icon: BarChart3 },
                  { id: "ai" as RightTab, label: "AI", icon: Wand2 },
                  { id: "scores" as RightTab, label: "Score", icon: Target },
                  { id: "metadata" as RightTab, label: "Meta", icon: Tag },
                  { id: "settings" as RightTab, label: "Mer", icon: Settings },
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

              {/* Tab Content */}
              <div className="flex-1 overflow-y-auto p-3">
                {/* SEO Tab */}
                {rightTab === "seo" && (
                  <div>
                    <div>
                      <SectionHeader id="seo-score" label="SEO Score" icon={BarChart3} />
                      {!(collapsedSections["seo-score"]) && (
                        <div className="pb-3">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-medium text-stone-600">SEO Score</span>
                            <span className={`text-lg font-bold ${seoScore >= 70 ? "text-green-600" : seoScore >= 40 ? "text-yellow-600" : "text-red-600"}`}>
                              {seoScore}
                            </span>
                          </div>
                          <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                            <div 
                              className={`h-full transition-all rounded-full ${seoScore >= 70 ? "bg-green-500" : seoScore >= 40 ? "bg-yellow-500" : "bg-red-500"}`}
                              style={{ width: `${seoScore}%` }}
                            />
                          </div>
                          <div className="space-y-1 mt-3">
                            {seoChecks.map((check, i) => (
                              <div key={i} className="flex items-start gap-1.5 text-xs py-0.5">
                                {check.passed ? (
                                  <Check size={12} className="text-green-500 mt-0.5 shrink-0" />
                                ) : check.warning ? (
                                  <AlertCircle size={12} className="text-yellow-500 mt-0.5 shrink-0" />
                                ) : (
                                  <X size={12} className="text-red-500 mt-0.5 shrink-0" />
                                )}
                                <span className="text-stone-600">{check.label}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="seo-keywords" label="Nøkkelord" icon={Tag} />
                      {!(collapsedSections["seo-keywords"]) && (
                        <div className="pb-3">
                          {keywordList.length > 0 ? (
                            keywordList.map((kw, i) => {
                              const { count, density } = countKeywordUsage(kw);
                              const passed = count >= 3;
                              const idealDensity = density >= 0.5 && density <= 2.5;
                              return (
                                <div key={i} className="flex items-center justify-between text-xs py-1">
                                  <span className="text-stone-700">{kw}</span>
                                  <div className="flex items-center gap-2">
                                    <span className={passed ? "text-green-600" : "text-stone-500"}>{count}x</span>
                                    <span className={`${idealDensity ? "text-green-600" : "text-yellow-600"}`}>
                                      {density.toFixed(1)}%
                                    </span>
                                  </div>
                                </div>
                              );
                            })
                          ) : (
                            <p className="text-xs text-stone-500">Legg til nøkkelord i Meta-fanen</p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="seo-links" label="Lenker" icon={Link2} />
                      {!(collapsedSections["seo-links"]) && (
                        <div className="pb-3">
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="text-stone-500">Interne</span>
                            <span className="text-stone-700">{(content.match(/href=["']\/[^"']+["']/g) || []).length}</span>
                          </div>
                          <div className="flex items-center justify-between text-xs mb-2">
                            <span className="text-stone-500">Eksterne</span>
                            <span className="text-stone-700">{(content.match(/href=["']https?:\/\/[^"']+["']/g) || []).length}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <Button 
                              variant="outline" 
                              size="sm" 
                              className="text-xs h-7" 
                              onClick={handleSuggestLinks}
                              disabled={isLoadingLinks || !content}
                              data-testid="button-suggest-links"
                            >
                              {isLoadingLinks ? <RefreshCw size={10} className="mr-1 animate-spin" /> : <Search size={10} className="mr-1" />}
                              Foreslå
                            </Button>
                            <Button 
                              variant="outline" 
                              size="sm" 
                              className="text-xs h-7" 
                              onClick={handleEnhanceLinks}
                              disabled={isEnhancingLinks || !article?.id}
                              data-testid="button-enhance-links"
                            >
                              {isEnhancingLinks ? <RefreshCw size={10} className="mr-1 animate-spin" /> : <Wand2 size={10} className="mr-1" />}
                              Auto-link
                            </Button>
                          </div>
                          {linkSuggestions.length > 0 && (
                            <div className="space-y-1 mt-2">
                              <p className="text-[10px] text-stone-400 mb-1">Klikk + for å sette inn i editoren</p>
                              {linkSuggestions.map((link, i) => (
                                <div key={i} className="text-xs p-1.5 bg-stone-50 rounded">
                                  <div className="flex items-center justify-between">
                                    <span className="text-stone-700 truncate flex-1" title={link.relevance}>{link.title}</span>
                                    <div className="flex items-center gap-1 ml-1">
                                      <button 
                                        onClick={() => handleInsertLink(link.url, link.anchor || link.title)} 
                                        className="text-[#D4AF37] hover:text-[#b8962e]"
                                        title="Sett inn lenke"
                                        data-testid={`button-insert-link-${i}`}
                                      >
                                        <Plus size={12} />
                                      </button>
                                      <button 
                                        onClick={() => window.open(link.url, "_blank")} 
                                        className="text-stone-400 hover:text-stone-600"
                                        title="Åpne artikkel"
                                      >
                                        <ExternalLink size={10} />
                                      </button>
                                    </div>
                                  </div>
                                  {link.anchor && (
                                    <span className="text-[10px] text-stone-400 italic">"{link.anchor}"</span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="seo-ai" label="AI Assistent" icon={Sparkles} />
                      {!(collapsedSections["seo-ai"]) && (
                        <div className="pb-3">
                          <Input
                            value={aiPrompt}
                            onChange={(e) => setAiPrompt(e.target.value)}
                            placeholder="Hva vil du skrive om?"
                            className="text-xs h-8 mb-2"
                            data-testid="input-ai-prompt"
                          />
                          <div className="grid grid-cols-2 gap-1">
                            <Button variant="outline" size="sm" className="text-[10px] h-7" onClick={() => handleAiAssist("write")} disabled={isGeneratingAi || !aiPrompt} data-testid="button-ai-write">
                              Skriv
                            </Button>
                            <Button variant="outline" size="sm" className="text-[10px] h-7" onClick={() => handleAiAssist("improve")} disabled={isGeneratingAi || !content} data-testid="button-ai-improve">
                              Forbedre
                            </Button>
                            <Button variant="outline" size="sm" className="text-[10px] h-7" onClick={() => handleAiAssist("shorter")} disabled={isGeneratingAi || !content} data-testid="button-ai-shorter">
                              Kortere
                            </Button>
                            <Button variant="outline" size="sm" className="text-[10px] h-7" onClick={() => handleAiAssist("longer")} disabled={isGeneratingAi || !content} data-testid="button-ai-longer">
                              Lengre
                            </Button>
                          </div>
                          {isGeneratingAi && (
                            <div className="flex items-center gap-1 text-xs text-stone-500 mt-2">
                              <RefreshCw size={10} className="animate-spin" />
                              Genererer...
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* AI Tab */}
                {rightTab === "ai" && (
                  <ArticleAIPanel
                    articleId={article?.id || undefined}
                    content={content}
                    title={title}
                    metaTitle={metaTitle}
                    metaDescription={metaDescription}
                    keywords={keywords}
                    featuredImageUrl={featuredImageUrl}
                    featuredImageAlt={featuredImageAlt}
                    excerpt={excerpt}
                    onContentUpdate={(newContent) => {
                      setContent(newContent);
                      setHasUnsavedChanges(true);
                    }}
                    onMetaTitleUpdate={(newMetaTitle) => {
                      setMetaTitle(newMetaTitle);
                      setHasUnsavedChanges(true);
                    }}
                    onMetaDescriptionUpdate={(newMetaDesc) => {
                      setMetaDescription(newMetaDesc);
                      setHasUnsavedChanges(true);
                    }}
                    onRestoreVersion={handleRestoreVersion}
                  />
                )}

                {/* Metadata Tab */}
                {rightTab === "metadata" && (
                  <div>
                    <div>
                      <SectionHeader id="meta-fields" label="Metadata" icon={FileText} />
                      {!(collapsedSections["meta-fields"]) && (
                        <div className="pb-3 space-y-3">
                          <div>
                            <Label className="text-xs text-stone-500">URL</Label>
                            <Input 
                              value={slug}
                              onChange={(e) => setSlug(e.target.value)}
                              className="h-8 text-xs mt-1"
                              placeholder="artikkel-url"
                              data-testid="input-slug"
                            />
                          </div>
                          <div>
                            <Label className="text-xs text-stone-500">Meta-tittel</Label>
                            <Input 
                              value={metaTitle}
                              onChange={(e) => setMetaTitle(e.target.value)}
                              className="h-8 text-xs mt-1"
                              placeholder="SEO-tittel"
                              data-testid="input-meta-title"
                            />
                            <p className="text-[10px] text-stone-500 mt-0.5">{metaTitle.length}/60</p>
                          </div>
                          <div>
                            <Label className="text-xs text-stone-500">Meta-beskrivelse</Label>
                            <Textarea 
                              value={metaDescription}
                              onChange={(e) => setMetaDescription(e.target.value)}
                              className="text-xs min-h-[50px] mt-1"
                              placeholder="Beskrivelse for søkemotorer..."
                              data-testid="input-meta-description"
                            />
                            <p className="text-[10px] text-stone-500 mt-0.5">{metaDescription.length}/160</p>
                          </div>
                          <div>
                            <Label className="text-xs text-stone-500">Kategori</Label>
                            <Select value={categoryId} onValueChange={setCategoryId}>
                              <SelectTrigger className="h-8 text-xs mt-1" data-testid="select-category">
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
                              className="h-8 text-xs mt-1"
                              placeholder="ord1, ord2, ord3"
                              data-testid="input-keywords"
                            />
                          </div>
                          {featuredImageUrl && (
                            <div>
                              <Label className="text-xs text-stone-500">Bilde alt-tekst</Label>
                              <Input 
                                value={featuredImageAlt}
                                onChange={(e) => setFeaturedImageAlt(e.target.value)}
                                className="h-8 text-xs mt-1"
                                placeholder="Beskriv bildet..."
                                data-testid="input-image-alt-sidebar"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="meta-ai-image" label="AI Bilde" icon={Wand2} />
                      {!(collapsedSections["meta-ai-image"]) && (
                        <div className="pb-3">
                          <Textarea
                            value={aiImagePrompt}
                            onChange={(e) => setAiImagePrompt(e.target.value)}
                            placeholder="Beskriv bildet du ønsker..."
                            className="text-xs min-h-[40px]"
                            data-testid="input-ai-image-prompt"
                          />
                          <Button 
                            size="sm" 
                            className="w-full mt-1.5 bg-[#D4AF37] hover:bg-[#C4A030] text-black text-xs h-7"
                            disabled={isGeneratingImage || !aiImagePrompt}
                            onClick={handleGenerateImage}
                            data-testid="button-generate-image"
                          >
                            {isGeneratingImage ? (
                              <><RefreshCw size={10} className="mr-1 animate-spin" /> Genererer...</>
                            ) : (
                              <><Sparkles size={10} className="mr-1" /> Generer bilde</>
                            )}
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Settings Tab */}
                {rightTab === "settings" && (
                  <div>
                    <div>
                      <SectionHeader id="settings-advanced" label="Avansert SEO" icon={Globe} />
                      {!(collapsedSections["settings-advanced"]) && (
                        <div className="pb-3">
                          <div className="space-y-2">
                            <div>
                              <Label className="text-[10px] text-stone-500">Canonical URL</Label>
                              <Input
                                value={canonicalUrl}
                                onChange={(e) => setCanonicalUrl(e.target.value)}
                                placeholder="https://betakaroten.plus/..."
                                className="h-7 text-xs mt-0.5"
                                data-testid="input-canonical-url"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <label className="flex items-center gap-2 text-xs cursor-pointer">
                                <input type="checkbox" checked={noIndex} onChange={(e) => setNoIndex(e.target.checked)} className="rounded border-stone-300" data-testid="checkbox-noindex" />
                                <span className="text-stone-600">noindex</span>
                              </label>
                              <label className="flex items-center gap-2 text-xs cursor-pointer">
                                <input type="checkbox" checked={noFollow} onChange={(e) => setNoFollow(e.target.checked)} className="rounded border-stone-300" data-testid="checkbox-nofollow" />
                                <span className="text-stone-600">nofollow</span>
                              </label>
                            </div>
                            {(noIndex || noFollow) && (
                              <div className="p-1.5 bg-amber-50 border border-amber-200 rounded text-[10px] text-amber-800">
                                <AlertCircle size={10} className="inline mr-0.5" />
                                {noIndex && noFollow 
                                  ? "Ikke indeksert, lenker ikke fulgt."
                                  : noIndex ? "Ikke vist i søkeresultater."
                                  : "Lenker ikke fulgt av søkemotorer."
                                }
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-stone-100">
                      <SectionHeader id="settings-social" label="Sosiale medier" icon={Share2} />
                      {!(collapsedSections["settings-social"]) && (
                        <div className="pb-3">
                          <div className="space-y-2">
                            <div>
                              <Label className="text-[10px] text-stone-500">OG Tittel</Label>
                              <Input value={ogTitle} onChange={(e) => setOgTitle(e.target.value)} placeholder={metaTitle || title || "Tittel..."} className="h-7 text-xs mt-0.5" data-testid="input-og-title" />
                            </div>
                            <div>
                              <Label className="text-[10px] text-stone-500">OG Beskrivelse</Label>
                              <Textarea value={ogDescription} onChange={(e) => setOgDescription(e.target.value)} placeholder={metaDescription || "Beskrivelse..."} rows={2} className="text-xs mt-0.5" data-testid="input-og-description" />
                            </div>
                            <div>
                              <Label className="text-[10px] text-stone-500">OG Bilde</Label>
                              <Input value={ogImage} onChange={(e) => setOgImage(e.target.value)} placeholder={featuredImageUrl || "https://..."} className="h-7 text-xs mt-0.5" data-testid="input-og-image" />
                            </div>
                          </div>

                          <h4 className="text-xs font-medium text-stone-600 mb-2 mt-3">Twitter</h4>
                          <div className="space-y-2">
                            <div>
                              <Label className="text-[10px] text-stone-500">Tittel</Label>
                              <Input value={twitterTitle} onChange={(e) => setTwitterTitle(e.target.value)} placeholder={ogTitle || metaTitle || title || "Tittel..."} className="h-7 text-xs mt-0.5" data-testid="input-twitter-title" />
                            </div>
                            <div>
                              <Label className="text-[10px] text-stone-500">Beskrivelse</Label>
                              <Textarea value={twitterDescription} onChange={(e) => setTwitterDescription(e.target.value)} placeholder={ogDescription || metaDescription || "Beskrivelse..."} rows={2} className="text-xs mt-0.5" data-testid="input-twitter-description" />
                            </div>
                            <div>
                              <Label className="text-[10px] text-stone-500">Bilde</Label>
                              <Input value={twitterImage} onChange={(e) => setTwitterImage(e.target.value)} placeholder={ogImage || featuredImageUrl || "https://..."} className="h-7 text-xs mt-0.5" data-testid="input-twitter-image" />
                            </div>
                          </div>

                          <h4 className="text-xs font-medium text-stone-600 mb-2 mt-3">Forhåndsvisning</h4>
                          <div className="border rounded-lg overflow-hidden">
                            {(ogImage || featuredImageUrl) && (
                              <img src={ogImage || featuredImageUrl || ""} alt="Preview" className="w-full h-28 object-cover" />
                            )}
                            <div className="p-2">
                              <p className="font-medium text-xs text-stone-800">{ogTitle || metaTitle || title || "Tittel"}</p>
                              <p className="text-[10px] text-stone-500 line-clamp-2 mt-0.5">{ogDescription || metaDescription || excerpt || "Beskrivelse..."}</p>
                              <p className="text-[10px] text-stone-500 mt-0.5">betakaroten.plus</p>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {article?.id && (
                      <div className="border-t border-stone-100">
                        <SectionHeader id="settings-history" label={`Historikk (${versions.length})`} icon={History} />
                        {!(collapsedSections["settings-history"]) && (
                          <div className="pb-3">
                            {versions.length > 0 ? (
                              versions.slice(0, 5).map((version) => (
                                <div key={version.id} className="flex items-center justify-between text-xs p-1.5 bg-stone-50 rounded mb-1">
                                  <div>
                                    <p className="text-stone-700">v{version.versionNumber}</p>
                                    <p className="text-[10px] text-stone-500">{new Date(version.createdAt).toLocaleDateString("nb-NO")}</p>
                                  </div>
                                  <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => handleRestoreVersion(version.id)} data-testid={`button-restore-version-${version.id}`}>
                                    <Undo size={12} />
                                  </Button>
                                </div>
                              ))
                            ) : (
                              <p className="text-xs text-stone-500">Ingen versjoner ennå</p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {rightTab === "scores" && (
                  <SEOScorePanel
                    content={content}
                    title={title}
                    metaTitle={metaTitle}
                    metaDescription={metaDescription}
                    keywords={keywords}
                    featuredImageUrl={featuredImageUrl}
                    featuredImageAlt={featuredImageAlt}
                    articleId={article?.id || undefined}
                  />
                )}
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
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

            <div className="flex gap-1 border-b border-stone-200 mb-2">
              <button
                className={`px-4 py-2 text-sm font-medium transition-colors ${
                  imageModalTab === "library"
                    ? "text-[#D4AF37] border-b-2 border-[#D4AF37]"
                    : "text-stone-500 hover:text-stone-700"
                }`}
                onClick={() => setImageModalTab("library")}
                data-testid="tab-image-library"
              >
                Mediebibliotek
              </button>
              <button
                className={`px-4 py-2 text-sm font-medium transition-colors ${
                  imageModalTab === "pexels"
                    ? "text-[#D4AF37] border-b-2 border-[#D4AF37]"
                    : "text-stone-500 hover:text-stone-700"
                }`}
                onClick={() => setImageModalTab("pexels")}
                data-testid="tab-image-pexels"
              >
                Pexels-arkiv
              </button>
            </div>

            {imageModalTab === "library" ? (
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
                    <img src={asset.url} alt={asset.altText || ""} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            ) : (
              <PexelsPanel
                mode="photo"
                onSelectImage={(url, alt) => {
                  setFeaturedImageUrl(url);
                  setFeaturedImageAlt(alt);
                }}
              />
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowImageModal(false)}>Avbryt</Button>
            <Button onClick={() => setShowImageModal(false)} className="bg-[#D4AF37] hover:bg-[#C4A030] text-black">Velg</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Video Modal */}
      <Dialog open={showVideoModal} onOpenChange={setShowVideoModal}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Play size={18} />
              Sett inn video
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label className="text-xs font-medium text-stone-600 mb-2 block">Lim inn URL (YouTube, Vimeo eller direkte MP4)</Label>
              <div className="flex gap-2">
                <Input
                  type="url"
                  placeholder="https://youtube.com/watch?v=... eller https://…/video.mp4"
                  id="video-url-input"
                  className="flex-1"
                  data-testid="input-video-url"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      const input = document.getElementById("video-url-input") as HTMLInputElement;
                      const url = input?.value?.trim();
                      if (!url) return;
                      const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
                      const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
                      let src = url, provider = "video";
                      if (ytMatch) { src = `https://www.youtube-nocookie.com/embed/${ytMatch[1]}`; provider = "youtube"; }
                      else if (vimeoMatch) { src = `https://player.vimeo.com/video/${vimeoMatch[1]}`; provider = "vimeo"; }
                      editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "embedWidget", attrs: { src, provider, originalUrl: url } }).run();
                      setShowVideoModal(false);
                    }
                  }}
                />
                <Button
                  variant="default"
                  className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
                  data-testid="button-insert-video-url"
                  onClick={() => {
                    const input = document.getElementById("video-url-input") as HTMLInputElement;
                    const url = input?.value?.trim();
                    if (!url) return;
                    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
                    const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
                    let src = url, provider = "video";
                    if (ytMatch) { src = `https://www.youtube-nocookie.com/embed/${ytMatch[1]}`; provider = "youtube"; }
                    else if (vimeoMatch) { src = `https://player.vimeo.com/video/${vimeoMatch[1]}`; provider = "vimeo"; }
                    editorRef.current?.getEditor()?.chain().focus().insertContent({ type: "embedWidget", attrs: { src, provider, originalUrl: url } }).run();
                    setShowVideoModal(false);
                  }}
                >
                  Sett inn
                </Button>
              </div>
            </div>
            <div className="border-t border-stone-200 pt-4">
              <Label className="text-xs font-medium text-stone-600 mb-2 block">Eller velg fra Pexels</Label>
              <PexelsPanel
                mode="video"
                onSelectVideo={(url, posterUrl) => {
                  editorRef.current?.getEditor()?.chain().focus().insertContent({
                    type: "embedWidget",
                    attrs: { src: url, provider: "video", originalUrl: url, poster: posterUrl || null },
                  }).run();
                  setShowVideoModal(false);
                }}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowVideoModal(false)}>Avbryt</Button>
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
              <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} min={new Date().toISOString().slice(0, 16)} data-testid="input-scheduled-at" />
            </div>
            <div>
              <Label>Automatisk avpublisering (valgfritt)</Label>
              <Input type="datetime-local" value={unpublishAt} onChange={(e) => setUnpublishAt(e.target.value)} min={scheduledAt || new Date().toISOString().slice(0, 16)} data-testid="input-unpublish-at" />
              <p className="text-xs text-stone-500 mt-1">Artikkelen arkiveres automatisk på dette tidspunktet</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowScheduleDialog(false)}>Avbryt</Button>
            <Button onClick={handleSchedule} className="bg-[#D4AF37] hover:bg-[#C4A030] text-black">
              <Clock size={16} className="mr-2" />
              Planlegg
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AI Kommandosentral Panel */}
      <AnimatePresence>
        {showCopilot && (
          <motion.div
            initial={{ opacity: 0, x: 400 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 400 }}
            transition={{ duration: 0.3 }}
            className="fixed right-4 top-16 bottom-4 w-96 z-50"
          >
            <CommandChat
              mode="article"
              articleContext={{
                articleId: article?.id,
                title,
                content,
                excerpt,
              }}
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

      {/* Keyboard Shortcuts Dialog */}
      <Dialog open={showKeyboardHelp} onOpenChange={setShowKeyboardHelp}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Keyboard size={18} />
              Tastatursnarveier
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {[
              { group: "Redigering", shortcuts: [
                { keys: "Ctrl + B", label: "Fet skrift" },
                { keys: "Ctrl + I", label: "Kursiv" },
                { keys: "Ctrl + U", label: "Understreking" },
                { keys: "Ctrl + K", label: "Sett inn lenke" },
                { keys: "Ctrl + Z", label: "Angre" },
                { keys: "Ctrl + Y", label: "Gjør om" },
              ]},
              { group: "Overskrifter", shortcuts: [
                { keys: "Ctrl + Shift + 1", label: "Overskrift 1" },
                { keys: "Ctrl + Shift + 2", label: "Overskrift 2" },
                { keys: "Ctrl + Shift + 3", label: "Overskrift 3" },
              ]},
              { group: "Blokker", shortcuts: [
                { keys: "/", label: "Åpne slash-meny" },
                { keys: "Ctrl + Shift + 8", label: "Punktliste" },
                { keys: "Ctrl + Shift + 9", label: "Nummerert liste" },
                { keys: "Ctrl + Shift + B", label: "Sitat" },
              ]},
              { group: "Studio", shortcuts: [
                { keys: "Ctrl + S", label: "Lagre utkast" },
                { keys: "Ctrl + Enter", label: "Publiser" },
                { keys: "Ctrl + Shift + F", label: "Fokus-modus" },
                { keys: "Esc", label: "Avslutt fokus-modus" },
              ]},
            ].map((group) => (
              <div key={group.group}>
                <h4 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">{group.group}</h4>
                <div className="space-y-1">
                  {group.shortcuts.map((s) => (
                    <div key={s.keys} className="flex items-center justify-between py-1">
                      <span className="text-sm text-stone-700">{s.label}</span>
                      <div className="flex gap-1">
                        {s.keys.split(" + ").map((k, i) => (
                          <kbd key={i} className="px-1.5 py-0.5 text-[10px] font-mono bg-stone-100 border border-stone-200 rounded text-stone-600">{k}</kbd>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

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
