import { useTranslation } from "react-i18next";
import {
  Check, X, AlertCircle, ExternalLink, Settings,
  Tag, Link2, Sparkles, Search, BarChart3,
  Plus, Wand2, RefreshCw, Undo, History,
  FileText, Globe, Share2, Target, Clock,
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
import type { RightTab } from "./ArticleStudio-types";
import type { Category, ArticleVersion } from "@shared/schema";

interface SectionHeaderProps {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  defaultOpen?: boolean;
  collapsedSections: Record<string, boolean>;
  toggleSection: (key: string) => void;
}

function PanelSectionHeader({ id, label, icon: Icon, defaultOpen = true, collapsedSections, toggleSection }: SectionHeaderProps) {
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
      <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform ${isCollapsed ? "-rotate-90" : ""}`}><path d="m6 9 6 6 6-6"/></svg>
    </button>
  );
}

interface RightPanelContentProps {
  rightTab: RightTab;
  collapsedSections: Record<string, boolean>;
  toggleSection: (key: string) => void;
  seoScore: number;
  seoChecks: { label: string; passed: boolean; warning?: boolean }[];
  keywordList: string[];
  countKeywordUsage: (kw: string) => { count: number; density: number };
  content: string;
  title: string;
  slug: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  categoryId: string;
  featuredImageUrl: string;
  featuredImageAlt: string;
  canonicalUrl: string;
  noIndex: boolean;
  noFollow: boolean;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  twitterTitle: string;
  twitterDescription: string;
  twitterImage: string;
  aiPrompt: string;
  isGeneratingAi: boolean;
  isLoadingLinks: boolean;
  isEnhancingLinks: boolean;
  isGeneratingImage: boolean;
  aiImagePrompt: string;
  linkSuggestions: { title: string; slug: string; url: string; anchor?: string; relevance: string }[];
  categories: Category[];
  versions: ArticleVersion[];
  articleId?: string;
  setSlug: (v: string) => void;
  setMetaTitle: (v: string) => void;
  setMetaDescription: (v: string) => void;
  setKeywords: (v: string) => void;
  setCategoryId: (v: string) => void;
  setFeaturedImageAlt: (v: string) => void;
  setCanonicalUrl: (v: string) => void;
  setNoIndex: (v: boolean) => void;
  setNoFollow: (v: boolean) => void;
  setOgTitle: (v: string) => void;
  setOgDescription: (v: string) => void;
  setOgImage: (v: string) => void;
  setTwitterTitle: (v: string) => void;
  setTwitterDescription: (v: string) => void;
  setTwitterImage: (v: string) => void;
  setAiPrompt: (v: string) => void;
  setAiImagePrompt: (v: string) => void;
  setContent: (v: string) => void;
  setHasUnsavedChanges: (v: boolean) => void;
  handleAiAssist: (action: string) => void;
  handleSuggestLinks: () => void;
  handleEnhanceLinks: () => void;
  handleInsertLink: (url: string, anchor: string) => void;
  handleGenerateImage: () => void;
  handleRestoreVersion: (versionId: string) => void;
}

export function RightPanelContent(props: RightPanelContentProps) {
  const {
    rightTab, collapsedSections, toggleSection,
    seoScore, seoChecks, keywordList, countKeywordUsage,
    content, title, slug, excerpt, metaTitle, metaDescription, keywords,
    categoryId, featuredImageUrl, featuredImageAlt,
    canonicalUrl, noIndex, noFollow,
    ogTitle, ogDescription, ogImage,
    twitterTitle, twitterDescription, twitterImage,
    aiPrompt, isGeneratingAi, isLoadingLinks, isEnhancingLinks,
    isGeneratingImage, aiImagePrompt, linkSuggestions,
    categories, versions, articleId,
    setSlug, setMetaTitle, setMetaDescription, setKeywords,
    setCategoryId, setFeaturedImageAlt,
    setCanonicalUrl, setNoIndex, setNoFollow,
    setOgTitle, setOgDescription, setOgImage,
    setTwitterTitle, setTwitterDescription, setTwitterImage,
    setAiPrompt, setAiImagePrompt,
    setContent, setHasUnsavedChanges,
    handleAiAssist, handleSuggestLinks, handleEnhanceLinks,
    handleInsertLink, handleGenerateImage, handleRestoreVersion,
  } = props;
  const { t } = useTranslation();

  const SH = (shProps: Omit<SectionHeaderProps, 'collapsedSections' | 'toggleSection'>) => (
    <PanelSectionHeader {...shProps} collapsedSections={collapsedSections} toggleSection={toggleSection} />
  );

  if (rightTab === "seo") {
    return (
      <div>
        <div>
          <SH id="seo-score" label={t("articleStudio.panels.sections.seoScore", "SEO Score")} icon={BarChart3} />
          {!(collapsedSections["seo-score"]) && (
            <div className="pb-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-stone-600">{t("articleStudio.panels.sections.seoScore", "SEO Score")}</span>
                <span className={`text-lg font-bold ${seoScore >= 70 ? "text-[#D4AF37]" : seoScore >= 40 ? "text-stone-500" : "text-stone-500"}`}>
                  {seoScore}
                </span>
              </div>
              <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                <div 
                  className={`h-full transition-all rounded-full ${seoScore >= 70 ? "bg-[#D4AF37]" : seoScore >= 40 ? "bg-stone-400" : "bg-stone-500"}`}
                  style={{ width: `${seoScore}%` }}
                />
              </div>
              <div className="space-y-1 mt-3">
                {seoChecks.map((check, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-xs py-0.5">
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
          <SH id="seo-keywords" label={t("articleStudio.panels.sections.keywords", t("articleStudioPanels:noekkelord"))} icon={Tag} />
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
                        <span className={passed ? "text-[#D4AF37]" : "text-stone-500"}>{count}x</span>
                        <span className={`${idealDensity ? "text-[#D4AF37]" : "text-stone-500"}`}>
                          {density.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="text-xs text-stone-500">{t("articleStudio.panels.keywordsEmpty", t("articleStudioPanels:leggTilNoekkelordIMeta"))}</p>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-stone-100">
          <SH id="seo-links" label={t("articleStudio.panels.sections.links", "Lenker")} icon={Link2} />
          {!(collapsedSections["seo-links"]) && (
            <div className="pb-3">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-stone-500">{t("articleStudio.panels.linkInternal", "Interne")}</span>
                <span className="text-stone-700">{(content.match(/href=["']\/[^"']+["']/g) || []).length}</span>
              </div>
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="text-stone-500">{t("articleStudio.panels.linkExternal", "Eksterne")}</span>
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
                  {t("articleStudio.panels.suggest", t("articleStudioPanels:foreslaa"))}
                </Button>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="text-xs h-7" 
                  onClick={handleEnhanceLinks}
                  disabled={isEnhancingLinks || !articleId}
                  data-testid="button-enhance-links"
                >
                  {isEnhancingLinks ? <RefreshCw size={10} className="mr-1 animate-spin" /> : <Wand2 size={10} className="mr-1" />}
                  {t("articleStudio.panels.autoLink", "Auto-link")}
                </Button>
              </div>
              {linkSuggestions.length > 0 && (
                <div className="space-y-1 mt-2">
                  <p className="text-[10px] text-stone-400 mb-1">{t("articleStudio.panels.linkInsertHint", t("articleStudioPanels:klikkForAaSetteInn"))}</p>
                  {linkSuggestions.map((link, i) => (
                    <div key={i} className="text-xs p-1.5 bg-stone-50 rounded">
                      <div className="flex items-center justify-between">
                        <span className="text-stone-700 truncate flex-1" title={link.relevance}>{link.title}</span>
                        <div className="flex items-center gap-1 ml-1">
                          <button 
                            onClick={() => handleInsertLink(link.url, link.anchor || link.title)} 
                            className="text-[#D4AF37] hover:text-[#b8962e]"
                            title={t("articleStudio.panels.insertLink", "Sett inn lenke")}
                            data-testid={`button-insert-link-${i}`}
                          >
                            <Plus size={12} />
                          </button>
                          <button 
                            onClick={() => window.open(link.url, "_blank")} 
                            className="text-stone-400 hover:text-stone-600"
                            title={t("articleStudio.panels.openArticle", t("articleStudioPanels:aapneArtikkel"))}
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
          <SH id="seo-ai" label={t("articleStudio.panels.sections.aiAssistant", "AI Assistent")} icon={Sparkles} />
          {!(collapsedSections["seo-ai"]) && (
            <div className="pb-3">
              <Input
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder={t("articleStudio.panels.aiPromptPlaceholder", "Hva vil du skrive om?")}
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
    );
  }

  if (rightTab === "ai") {
    return (
      <ArticleAIPanel
        articleId={articleId || undefined}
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
    );
  }

  if (rightTab === "metadata") {
    return (
      <div>
        <div>
          <SH id="meta-fields" label="Metadata" icon={FileText} />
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
                  placeholder={t("articleStudioPanels:beskrivelseForSoekemotorer")}
                  data-testid="input-meta-description"
                />
                <p className="text-[10px] text-stone-500 mt-0.5">{metaDescription.length}/160</p>
              </div>
              <div>
                <Label className="text-xs text-stone-500">Kategori</Label>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger className="h-8 text-xs mt-1" data-testid="select-category">
                    <SelectValue placeholder={t("articleStudioPanels:velgKategori")} />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>{cat.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs text-stone-500">{t("articleStudioPanels:noekkelord")}</Label>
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
          <SH id="meta-ai-image" label="AI Bilde" icon={Wand2} />
          {!(collapsedSections["meta-ai-image"]) && (
            <div className="pb-3">
              <Textarea
                value={aiImagePrompt}
                onChange={(e) => setAiImagePrompt(e.target.value)}
                placeholder={t("articleStudioPanels:beskrivBildetDuOensker")}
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
    );
  }

  if (rightTab === "settings") {
    return (
      <div>
        <div>
          <SH id="settings-advanced" label="Avansert SEO" icon={Globe} />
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
                  <div className="p-1.5 bg-stone-50 border border-stone-200 rounded text-[10px] text-stone-700">
                    <AlertCircle size={10} className="inline mr-0.5" />
                    {noIndex && noFollow 
                      ? "Ikke indeksert, lenker ikke fulgt."
                      : noIndex ? t("articleStudioPanels:ikkeVistISoekeresultater")
                      : t("articleStudioPanels:lenkerIkkeFulgtAvSoekemotorer")
                    }
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-stone-100">
          <SH id="settings-social" label="Sosiale medier" icon={Share2} />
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

              <h4 className="text-xs font-medium text-stone-600 mb-2 mt-3">{t("articleStudioPanels:forhaandsvisning")}</h4>
              <div className="border rounded-none overflow-hidden">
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

        {articleId && (
          <div className="border-t border-stone-100">
            <SH id="settings-history" label={`Historikk (${versions.length})`} icon={History} />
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
                  <p className="text-xs text-stone-500">{t("articleStudioPanels:ingenVersjonerEnnaa")}</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (rightTab === "scores") {
    return (
      <SEOScorePanel
        content={content}
        title={title}
        metaTitle={metaTitle}
        metaDescription={metaDescription}
        keywords={keywords}
        featuredImageUrl={featuredImageUrl}
        featuredImageAlt={featuredImageAlt}
        articleId={articleId || undefined}
      />
    );
  }

  return null;
}
