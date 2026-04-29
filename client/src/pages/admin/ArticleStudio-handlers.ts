import type { RefObject } from "react";
import { useCallback } from "react";
import { apiRequest } from "@/lib/queryClient";
import type { RichTextEditorHandle } from "@/components/RichTextEditor";
import type { QueryClient } from "@tanstack/react-query";

interface ToastFn {
  (opts: { title: string; description: string; variant?: "default" | "destructive" | null }): void;
}

export interface ArticleHandlersDeps {
  article: { id?: string; [key: string]: unknown } | null;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  categoryId: string;
  status: string;
  featuredImageUrl: string;
  featuredImageAlt: string;
  scheduledAt: string;
  unpublishAt: string;
  canonicalUrl: string;
  noIndex: boolean;
  noFollow: boolean;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  twitterTitle: string;
  twitterDescription: string;
  twitterImage: string;
  articleVersion: number;
  aiPrompt: string;
  aiImagePrompt: string;
  contentHistory: string[];
  historyIndex: number;
  setIsSaving: (v: boolean) => void;
  setArticleVersion: (v: number) => void;
  setLastSaved: (v: Date | null) => void;
  setHasUnsavedChanges: (v: boolean) => void;
  setContent: (v: string) => void;
  setTitle: (v: string) => void;
  setExcerpt: (v: string) => void;
  setFeaturedImageUrl: (v: string) => void;
  setFeaturedImageAlt: (v: string) => void;
  setIsGeneratingAi: (v: boolean) => void;
  setAiPrompt: (v: string) => void;
  setIsGeneratingImage: (v: boolean) => void;
  setAiImagePrompt: (v: string) => void;
  setIsAutoGeneratingImages: (v: boolean) => void;
  setLinkSuggestions: (v: { title: string; slug: string; url: string; anchor?: string; relevance: string }[]) => void;
  setIsLoadingLinks: (v: boolean) => void;
  setIsEnhancingLinks: (v: boolean) => void;
  setShowScheduleDialog: (v: boolean) => void;
  setContentHistory: (fn: (prev: string[]) => string[]) => void;
  setHistoryIndex: (fn: (prev: number) => number) => void;
  editorRef: RefObject<RichTextEditorHandle | null>;
  toast: ToastFn;
  queryClient: QueryClient;
  onSave: () => void;
  onClose: () => void;
}

export function useArticleHandlers(deps: ArticleHandlersDeps) {
  const {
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
  } = deps;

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

  const handleSave = async (newStatus?: string) => {
    setIsSaving(true);
    try {
      const articleData = {
        title, slug, excerpt, content,
        metaTitle: metaTitle || title,
        metaDescription, keywords,
        categoryId: categoryId || null,
        status: newStatus || status,
        featuredImageUrl, featuredImageAlt,
        publishedAt: (newStatus === "published" || status === "published") ? new Date().toISOString() : null,
        scheduledAt: newStatus === "scheduled" && scheduledAt ? new Date(scheduledAt).toISOString() : null,
        unpublishAt: unpublishAt ? new Date(unpublishAt).toISOString() : null,
        canonicalUrl: canonicalUrl || null,
        noIndex, noFollow,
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
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
      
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
      queryClient.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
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

  return {
    handleContentChange, handleUndo, handleRedo,
    handleSave, handleDelete, handleRestoreVersion,
    handleAiAssist, handleGenerateImage, handleAutoGenerateImages,
    handleSuggestLinks, handleEnhanceLinks, handleInsertLink, handleSchedule,
  };
}
