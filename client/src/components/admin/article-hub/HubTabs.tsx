import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/admin-utils";
import { sanitizeHtml } from "@/lib/sanitize";
import { processWidgets } from "@/lib/article-widgets";
import { ARTICLE_PROSE_CLASSES } from "@/lib/article-styles";
import {
  Image as ImageIcon,
  Search,
  Link2,
  ExternalLink,
  BarChart3,
  Bot,
  Layers,
  FileText,
  Wand2,
  Loader2,
  CheckCircle2,
  Eye,
  Gauge,
} from "lucide-react";

export type HubTab =
  | "innhold"
  | "bilder"
  | "seo"
  | "kilder"
  | "lenker"
  | "ytelse"
  | "kvalitet"
  | "ai-historie"
  | "varianter"
  | "review";

export const TAB_CONFIG: { key: HubTab; label: string; icon: typeof FileText }[] = [
  { key: "innhold", label: "Innhold", icon: FileText },
  { key: "bilder", label: "Bilder", icon: ImageIcon },
  { key: "seo", label: "SEO", icon: Search },
  { key: "kilder", label: "Kilder", icon: ExternalLink },
  { key: "lenker", label: "Lenker", icon: Link2 },
  { key: "ytelse", label: "Ytelse", icon: BarChart3 },
  // Task #661 — Aggregert novelty/widget-statistikk fra Task #639
  { key: "kvalitet", label: "Kvalitet", icon: Gauge },
  { key: "ai-historie", label: "AI-historie", icon: Bot },
  { key: "varianter", label: "Varianter", icon: Layers },
  { key: "review", label: "Review", icon: CheckCircle2 },
];

interface ArticleData {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  keywords: string | null;
  featuredImageUrl: string | null;
  featuredImageAlt: string | null;
  shortAnswer: string | null;
  citations: { title: string; url: string; publisher: string }[] | null;
  articleInternalLinks: { slug: string; title: string }[] | null;
  articleExternalLinks: { url: string; title: string }[] | null;
  views: number;
  seoScore: number | null;
  llmScore: number | null;
  readabilityScore: number | null;
  aiQualityScore: number | null;
  status: string;
  reviewStatus: string | null;
}

interface AuditLog {
  id: string;
  action: string;
  userMessage: string | null;
  aiResponse: string | null;
  suggestionType: string | null;
  suggestionPreview: string | null;
  wasApplied: boolean;
  createdAt: string;
}

interface Variant {
  index: number;
  title: string;
  content: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  shortAnswer: string;
  angle: string;
}

export function ContentTab({ article }: { article: ArticleData }) {
  const html = processWidgets(sanitizeHtml(article.content));
  return (
    <div className="bg-white border border-stone-200" data-testid="tab-innhold">
      <div className="px-6 py-4 border-b border-stone-200">
        <h2 className="text-2xl font-serif text-stone-900">{article.title}</h2>
        {article.excerpt && (
          <p className="text-sm text-stone-600 mt-2 leading-relaxed">{article.excerpt}</p>
        )}
      </div>
      <div className="px-6 py-6 max-h-[calc(100vh-220px)] overflow-y-auto">
        <article className={ARTICLE_PROSE_CLASSES} dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </div>
  );
}

export function ImagesTab({ article }: { article: ArticleData }) {
  const contextualMatches = (article.content.match(/<img[^>]+src="([^"]+)"[^>]*>/gi) || []).map(m => {
    const src = m.match(/src="([^"]+)"/)?.[1] || "";
    const alt = m.match(/alt="([^"]*)"/)?.[1] || "";
    return { src, alt };
  });

  return (
    <div className="space-y-4" data-testid="tab-bilder">
      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <ImageIcon size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Forsidebilde</span>
        </div>
        <div className="p-4">
          {article.featuredImageUrl ? (
            <div className="space-y-2">
              <img src={article.featuredImageUrl} alt={article.featuredImageAlt || ""} className="w-full max-w-md border border-stone-200" data-testid="img-featured" />
              <p className="text-xs text-stone-500">{article.featuredImageAlt || "Mangler alt-tekst"}</p>
            </div>
          ) : (
            <p className="text-sm text-stone-400">Ingen forsidebilde</p>
          )}
        </div>
      </div>

      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ImageIcon size={14} className="text-stone-700" />
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Innholdsbilder ({contextualMatches.length})</span>
          </div>
        </div>
        <div className="p-4">
          {contextualMatches.length === 0 ? (
            <p className="text-sm text-stone-400">Ingen innholdsbilder</p>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {contextualMatches.map((img, idx) => (
                <div key={idx} className="space-y-1" data-testid={`img-contextual-${idx}`}>
                  <img src={img.src} alt={img.alt} className="w-full border border-stone-200" />
                  <p className="text-[10px] text-stone-500 truncate" title={img.alt}>{img.alt || "Mangler alt"}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SeoTab({ article }: { article: ArticleData }) {
  return (
    <div className="space-y-4" data-testid="tab-seo">
      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <Search size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">SEO Meta</span>
        </div>
        <dl className="p-4 space-y-3">
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Meta-tittel</dt>
            <dd className="text-sm text-stone-800" data-testid="text-meta-title">{article.metaTitle || "—"}</dd>
            <p className="text-[10px] text-stone-400 mt-0.5">{article.metaTitle?.length || 0} tegn</p>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Meta-beskrivelse</dt>
            <dd className="text-sm text-stone-800" data-testid="text-meta-description">{article.metaDescription || "—"}</dd>
            <p className="text-[10px] text-stone-400 mt-0.5">{article.metaDescription?.length || 0} tegn</p>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Nøkkelord</dt>
            <dd className="text-sm text-stone-800" data-testid="text-keywords">{article.keywords || "—"}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Kort svar (LLM)</dt>
            <dd className="text-sm text-stone-800 leading-relaxed" data-testid="text-short-answer">{article.shortAnswer || "—"}</dd>
          </div>
        </dl>
      </div>

      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200">
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Score-oversikt</span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-stone-100">
          {[
            { label: "SEO", value: article.seoScore },
            { label: "Lesbarhet", value: article.readabilityScore },
            { label: "LLM", value: article.llmScore },
            { label: "AI-kvalitet", value: article.aiQualityScore },
          ].map(s => (
            <div key={s.label} className="bg-white p-4 text-center" data-testid={`score-${s.label}`}>
              <div className="text-2xl font-bold text-stone-900">{s.value ?? "—"}</div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 mt-1">{s.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SourcesTab({ article }: { article: ArticleData }) {
  const citations = article.citations || [];
  return (
    <div className="bg-white border border-stone-200" data-testid="tab-kilder">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
        <ExternalLink size={14} className="text-stone-700" />
        <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Kilder ({citations.length})</span>
      </div>
      <div className="p-4">
        {citations.length === 0 ? (
          <p className="text-sm text-stone-400">Ingen kilder oppgitt</p>
        ) : (
          <ul className="space-y-2">
            {citations.map((c, idx) => (
              <li key={idx} className="border border-stone-200 px-3 py-2" data-testid={`citation-${idx}`}>
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-sm text-stone-900 hover:underline block">
                  {c.title}
                </a>
                <p className="text-[11px] text-stone-500 mt-0.5">{c.publisher}</p>
                <p className="text-[10px] text-stone-400 truncate mt-0.5">{c.url}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function LinksTab({ article }: { article: ArticleData }) {
  const internal = article.articleInternalLinks || [];
  const external = article.articleExternalLinks || [];

  return (
    <div className="space-y-4" data-testid="tab-lenker">
      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <Link2 size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Interne lenker ({internal.length})</span>
        </div>
        <div className="p-4">
          {internal.length === 0 ? (
            <p className="text-sm text-stone-400">Ingen interne lenker</p>
          ) : (
            <ul className="space-y-1">
              {internal.map((l, idx) => (
                <li key={idx} className="text-sm flex items-center justify-between border-b border-stone-100 py-1.5" data-testid={`link-internal-${idx}`}>
                  <span className="text-stone-800">{l.title}</span>
                  <code className="text-[10px] text-stone-400">/{l.slug}</code>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <ExternalLink size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Eksterne lenker ({external.length})</span>
        </div>
        <div className="p-4">
          {external.length === 0 ? (
            <p className="text-sm text-stone-400">Ingen eksterne lenker</p>
          ) : (
            <ul className="space-y-1">
              {external.map((l, idx) => (
                <li key={idx} className="text-sm flex items-center justify-between border-b border-stone-100 py-1.5" data-testid={`link-external-${idx}`}>
                  <span className="text-stone-800">{l.title}</span>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-[10px] text-stone-400 hover:text-stone-700 truncate max-w-[260px]">{l.url}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export function PerformanceTab({ article, viewCount }: { article: ArticleData; viewCount: number }) {
  return (
    <div className="space-y-4" data-testid="tab-ytelse">
      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
          <BarChart3 size={14} className="text-stone-700" />
          <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Trafikk</span>
        </div>
        <div className="grid grid-cols-3 gap-px bg-stone-100">
          <div className="bg-white p-4 text-center" data-testid="metric-views">
            <div className="text-2xl font-bold text-stone-900">{viewCount}</div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500 mt-1">Visninger</div>
          </div>
          <div className="bg-white p-4 text-center" data-testid="metric-status">
            <div className="text-sm font-semibold text-stone-900">{article.status}</div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500 mt-1">Status</div>
          </div>
          <div className="bg-white p-4 text-center" data-testid="metric-review">
            <div className="text-sm font-semibold text-stone-900">{article.reviewStatus || "—"}</div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500 mt-1">Review-status</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiHistoryTab({ logs }: { logs: AuditLog[] }) {
  return (
    <div className="bg-white border border-stone-200" data-testid="tab-ai-historie">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
        <Bot size={14} className="text-stone-700" />
        <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">AI-historikk ({logs.length})</span>
      </div>
      <div className="p-4 max-h-[calc(100vh-220px)] overflow-y-auto">
        {logs.length === 0 ? (
          <p className="text-sm text-stone-400">Ingen AI-historikk</p>
        ) : (
          <ul className="space-y-2">
            {logs.map(l => (
              <li key={l.id} className="border border-stone-200 px-3 py-2" data-testid={`log-${l.id}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-800">{l.action}</span>
                  <div className="flex items-center gap-2">
                    {l.wasApplied && <CheckCircle2 size={11} className="text-emerald-600" />}
                    <span className="text-[10px] text-stone-400">{new Date(l.createdAt).toLocaleString("nb-NO")}</span>
                  </div>
                </div>
                {l.userMessage && <p className="text-[11px] text-stone-600 mt-1 italic">«{l.userMessage}»</p>}
                {l.suggestionPreview && <p className="text-[11px] text-stone-700 mt-1 leading-snug">{l.suggestionPreview}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function VariantsTab({
  variants,
  isGenerating,
  onGenerate,
  onApply,
  applyingIndex,
}: {
  variants: Variant[];
  isGenerating: boolean;
  onGenerate: () => void;
  onApply: (variant: Variant) => void;
  applyingIndex: number | null;
}) {
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const previewVariant = previewIdx !== null ? variants[previewIdx] : null;

  return (
    <div className="space-y-4" data-testid="tab-varianter">
      <div className="bg-white border border-stone-200">
        <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers size={14} className="text-stone-700" />
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">Varianter ({variants.length})</span>
          </div>
          <button
            onClick={onGenerate}
            disabled={isGenerating}
            className="text-[11px] px-2.5 py-1 bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5"
            data-testid="button-generate-variants-tab"
          >
            {isGenerating ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />}
            {isGenerating ? "Genererer..." : "Generer varianter"}
          </button>
        </div>
        <div className="p-4 space-y-3">
          {variants.length === 0 && !isGenerating && (
            <p className="text-sm text-stone-400">Ingen varianter generert ennå. Klikk «Generer varianter» for å lage 2-3 versjoner.</p>
          )}
          {variants.map((v, idx) => (
            <div key={idx} className="border border-stone-200" data-testid={`variant-${idx}`}>
              <div className="px-3 py-2 border-b border-stone-100 bg-stone-50">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase tracking-wider text-stone-500">Variant {idx + 1}</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPreviewIdx(previewIdx === idx ? null : idx)}
                      className="text-[10px] px-2 py-0.5 border border-stone-200 hover:border-stone-400 inline-flex items-center gap-1"
                      data-testid={`button-preview-variant-${idx}`}
                    >
                      <Eye size={10} /> {previewIdx === idx ? "Skjul" : "Vis"}
                    </button>
                    <button
                      onClick={() => onApply(v)}
                      disabled={applyingIndex === idx}
                      className="text-[10px] px-2 py-0.5 bg-[#D4AF37] text-stone-900 hover:bg-[#C4A030] disabled:opacity-50 inline-flex items-center gap-1"
                      data-testid={`button-apply-variant-${idx}`}
                    >
                      {applyingIndex === idx ? <Loader2 size={10} className="animate-spin" /> : null}
                      Bruk denne
                    </button>
                  </div>
                </div>
              </div>
              <div className="p-3 space-y-1.5">
                <h3 className="text-sm font-semibold text-stone-900">{v.title}</h3>
                <p className="text-[11px] text-stone-500 italic">{v.angle}</p>
                <p className="text-xs text-stone-700 leading-snug">{v.excerpt}</p>
                {previewIdx === idx && (
                  <article
                    className={`${ARTICLE_PROSE_CLASSES} mt-3 max-h-96 overflow-y-auto border-t border-stone-100 pt-3`}
                    dangerouslySetInnerHTML={{ __html: processWidgets(sanitizeHtml(v.content)) }}
                    data-testid={`variant-preview-${idx}`}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function useApplyVariant(articleId: string, onDone: () => void) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (variant: Variant) => {
      return apiRequest(`/api/articles/${articleId}`, {
        method: "PUT",
        body: JSON.stringify({
          title: variant.title,
          content: variant.content,
          excerpt: variant.excerpt,
          metaTitle: variant.metaTitle,
          metaDescription: variant.metaDescription,
          shortAnswer: variant.shortAnswer,
        }),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: () => {
      toast({ title: "Variant brukt", description: "Artikkelen er oppdatert" });
      queryClient.invalidateQueries({ queryKey: ["article-hub", articleId] });
      // Task #661 — variant-bytte kan endre novelty/widget-status.
      queryClient.invalidateQueries({ queryKey: ["article-hub-quality-stats"] });
      onDone();
    },
    onError: err => toast({ title: "Kunne ikke bruke variant", description: String(err), variant: "destructive" }),
  });
}
