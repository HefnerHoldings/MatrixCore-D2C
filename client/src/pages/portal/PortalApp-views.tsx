import { useState, useCallback, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import DOMPurify from "dompurify";
import type { Campaign, Article } from "./PortalApp-types";
import { fmtDate } from "./PortalApp-types";
import { formatKrCompact } from "@/lib/admin-utils";
export { SalgView, SvindelView, VarslerView } from "./PortalApp-views2";

export function KPICard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
      <p className="text-[10px] text-zinc-500 uppercase tracking-wider">{label}</p>
      <p className="text-lg font-bold text-white mt-0.5">{value}</p>
    </div>
  );
}

export function LoadingSpinner() {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="w-8 h-8 border-2 border-zinc-700 border-t-[#D4AF37] rounded-full animate-spin" />
    </div>
  );
}

export function KampanjerView() {
  const queryClient = useQueryClient();
  const { data: campaigns = [], isLoading } = useQuery<Campaign[]>({
    queryKey: ["portal-campaigns"],
    queryFn: async () => {
      const res = await fetch("/api/portal/campaigns", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  const [utmUrl, setUtmUrl] = useState("");
  const [pixelTag, setPixelTag] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [newCampaign, setNewCampaign] = useState({ name: "", platform: "facebook", objective: "conversions" });

  const [expandedDetail, setExpandedDetail] = useState<{ variants: Array<{ id: string; variantName: string; headline: string; impressions: number; clicks: number; conversions: number; spend: number; status: string }> } | null>(null);

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/portal/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newCampaign),
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portal-campaigns"] });
      setShowCreateForm(false);
      setNewCampaign({ name: "", platform: "facebook", objective: "conversions" });
    },
  });

  const generateUtm = useCallback((campaign: Campaign) => {
    const slug = campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
    const url = `https://betakaroten.plus?utm_source=${campaign.platform}&utm_medium=cpc&utm_campaign=${slug}`;
    setUtmUrl(url);
  }, []);

  const generatePixel = useCallback((campaign: Campaign) => {
    const tag = `<!-- Royal Tan Pixel - ${campaign.name} -->\n<img src="https://betakaroten.plus/api/pixel?c=${campaign.id}&src=${campaign.platform}" width="1" height="1" style="display:none" />\n<script>!function(){var p=new URLSearchParams(location.search);if(p.get('utm_campaign')){fetch('/api/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({campaign:'${campaign.id}',source:p.get('utm_source'),event:'pageview'})})}}();</script>`;
    setPixelTag(tag);
  }, []);

  const variantRequestRef = useRef(0);
  const loadVariants = useCallback(async (campaignId: string) => {
    if (expandedId === campaignId) {
      setExpandedId(null);
      setExpandedDetail(null);
      return;
    }
    const requestId = ++variantRequestRef.current;
    setExpandedId(campaignId);
    setExpandedDetail(null);
    try {
      const res = await fetch(`/api/portal/campaigns/${campaignId}`, { credentials: "include" });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (variantRequestRef.current === requestId) {
        setExpandedDetail({ variants: data.variants || [] });
      }
    } catch {
      if (variantRequestRef.current === requestId) {
        setExpandedDetail({ variants: [] });
      }
    }
  }, [expandedId]);

  if (isLoading) return <LoadingSpinner />;

  return (
    <div className="p-4 pb-24" data-testid="portal-kampanjer">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold text-white">Kampanjer</h2>
        <button
          onClick={() => setShowCreateForm(!showCreateForm)}
          className="text-xs bg-[#D4AF37] text-[#0d0d0d] px-3 py-1.5 rounded-lg font-medium"
          data-testid="button-new-campaign"
        >
          + Ny kampanje
        </button>
      </div>

      {showCreateForm && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 mb-4" data-testid="form-new-campaign">
          <div className="space-y-3">
            <input
              type="text"
              placeholder="Kampanjenavn"
              value={newCampaign.name}
              onChange={e => setNewCampaign(p => ({ ...p, name: e.target.value }))}
              className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
              data-testid="input-campaign-name"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Plattform</label>
                <select
                  value={newCampaign.platform}
                  onChange={e => setNewCampaign(p => ({ ...p, platform: e.target.value }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="select-campaign-platform"
                >
                  <option value="facebook">Facebook/Meta</option>
                  <option value="google">Google Ads</option>
                  <option value="tiktok">TikTok</option>
                  <option value="snapchat">Snapchat</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Mål</label>
                <select
                  value={newCampaign.objective}
                  onChange={e => setNewCampaign(p => ({ ...p, objective: e.target.value }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="select-campaign-objective"
                >
                  <option value="conversions">Konverteringer</option>
                  <option value="traffic">Trafikk</option>
                  <option value="awareness">Merkevarebevissthet</option>
                  <option value="engagement">Engasjement</option>
                </select>
              </div>
            </div>
            <button
              onClick={() => createMutation.mutate()}
              disabled={!newCampaign.name || createMutation.isPending}
              className="w-full py-2.5 bg-[#D4AF37] text-[#0d0d0d] font-medium rounded-lg text-sm disabled:opacity-50"
              data-testid="button-create-campaign"
            >
              {createMutation.isPending ? "Oppretter..." : "Opprett kampanje"}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 mb-5">
        <KPICard label="Totalt forbruk" value={formatKrCompact(campaigns.reduce((s, c) => s + c.totalSpend, 0))} />
        <KPICard label="Konverteringer" value={String(campaigns.reduce((s, c) => s + c.totalConversions, 0))} />
        <KPICard label="CTR snitt" value={`${(campaigns.reduce((s, c) => s + parseFloat(c.ctr), 0) / Math.max(campaigns.length, 1)).toFixed(2)}%`} />
        <KPICard label="ROAS snitt" value={`${(campaigns.reduce((s, c) => s + parseFloat(c.roas), 0) / Math.max(campaigns.length, 1)).toFixed(1)}x`} />
      </div>

      <div className="space-y-3">
        {campaigns.map(c => (
          <div key={c.id} className="bg-zinc-900 border border-zinc-800 rounded-lg p-4" data-testid={`card-campaign-${c.id}`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-white font-medium text-sm truncate">{c.name}</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${c.status === "active" ? "bg-emerald-900/50 text-emerald-400" : "bg-zinc-800 text-zinc-400"}`}>
                {c.status === "active" ? "Aktiv" : c.status}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div><span className="text-zinc-500">Visninger</span><br /><span className="text-white">{c.totalImpressions.toLocaleString()}</span></div>
              <div><span className="text-zinc-500">Klikk</span><br /><span className="text-white">{c.totalClicks.toLocaleString()}</span></div>
              <div><span className="text-zinc-500">CTR</span><br /><span className="text-[#D4AF37]">{c.ctr}%</span></div>
              <div><span className="text-zinc-500">Forbruk</span><br /><span className="text-white">{formatKrCompact(c.totalSpend)}</span></div>
              <div><span className="text-zinc-500">Konv.</span><br /><span className="text-white">{c.totalConversions}</span></div>
              <div><span className="text-zinc-500">ROAS</span><br /><span className="text-[#D4AF37]">{c.roas}x</span></div>
            </div>
            <div className="flex items-center gap-2 mt-3 flex-wrap">
              <button
                onClick={() => generateUtm(c)}
                className="text-[10px] text-[#D4AF37] border border-[#D4AF37]/30 px-2 py-1 rounded"
                data-testid={`button-utm-${c.id}`}
              >
                UTM-lenke
              </button>
              <button
                onClick={() => generatePixel(c)}
                className="text-[10px] text-emerald-400 border border-emerald-800/30 px-2 py-1 rounded"
                data-testid={`button-pixel-${c.id}`}
              >
                Pikseltag
              </button>
              <button
                onClick={() => loadVariants(c.id)}
                className="text-[10px] text-blue-400 border border-blue-800/30 px-2 py-1 rounded"
                data-testid={`button-variants-${c.id}`}
              >
                {expandedId === c.id ? "Skjul" : `A/B (${c.variantCount})`}
              </button>
              <span className="text-[10px] text-zinc-600">{c.platform}</span>
            </div>

            {expandedId === c.id && expandedDetail && (
              <div className="mt-3 border-t border-zinc-800 pt-3" data-testid={`variants-${c.id}`}>
                <p className="text-[11px] text-zinc-400 mb-2 font-medium">A/B-varianter</p>
                {expandedDetail.variants.length === 0 ? (
                  <p className="text-[11px] text-zinc-600">Ingen varianter</p>
                ) : (
                  <div className="space-y-2">
                    {expandedDetail.variants.map((v) => (
                      <div key={v.id} className="bg-zinc-800/50 rounded p-2 text-[11px]" data-testid={`variant-${v.id}`}>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-white font-medium">{v.variantName || v.headline || "Variant"}</span>
                          <span className={`text-[9px] px-1.5 py-0.5 rounded ${v.status === "active" ? "bg-emerald-900/40 text-emerald-400" : "bg-zinc-700 text-zinc-400"}`}>{v.status}</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1 text-[10px]">
                          <div><span className="text-zinc-500">Visn.</span> <span className="text-white">{(v.impressions || 0).toLocaleString()}</span></div>
                          <div><span className="text-zinc-500">Klikk</span> <span className="text-white">{(v.clicks || 0).toLocaleString()}</span></div>
                          <div><span className="text-zinc-500">Konv.</span> <span className="text-white">{v.conversions || 0}</span></div>
                          <div><span className="text-zinc-500">Kost.</span> <span className="text-white">{formatKrCompact(v.spend || 0)}</span></div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        {campaigns.length === 0 && <p className="text-zinc-500 text-sm text-center py-8">Ingen kampanjer tilgjengelig</p>}
      </div>

      {utmUrl && (
        <div className="fixed inset-0 bg-black/70 flex items-end z-50" onClick={() => setUtmUrl("")}>
          <div className="w-full bg-zinc-900 rounded-t-2xl p-5" onClick={e => e.stopPropagation()}>
            <p className="text-zinc-400 text-xs mb-2">UTM-lenke</p>
            <p className="text-white text-xs bg-zinc-800 p-3 rounded break-all mb-3" data-testid="text-utm-url">{utmUrl}</p>
            <button
              onClick={() => { navigator.clipboard.writeText(utmUrl); setUtmUrl(""); }}
              className="w-full py-3 bg-[#D4AF37] text-[#0d0d0d] font-semibold rounded-lg text-sm"
              data-testid="button-copy-utm"
            >
              Kopier til utklippstavle
            </button>
          </div>
        </div>
      )}

      {pixelTag && (
        <div className="fixed inset-0 bg-black/70 flex items-end z-50" onClick={() => setPixelTag("")}>
          <div className="w-full bg-zinc-900 rounded-t-2xl p-5" onClick={e => e.stopPropagation()}>
            <p className="text-zinc-400 text-xs mb-2">Pikseltag (lim inn på landingssiden)</p>
            <pre className="text-white text-[10px] bg-zinc-800 p-3 rounded overflow-x-auto mb-3 whitespace-pre-wrap" data-testid="text-pixel-tag">{pixelTag}</pre>
            <button
              onClick={() => { navigator.clipboard.writeText(pixelTag); setPixelTag(""); }}
              className="w-full py-3 bg-[#D4AF37] text-[#0d0d0d] font-semibold rounded-lg text-sm"
              data-testid="button-copy-pixel"
            >
              Kopier til utklippstavle
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ArtiklerView() {
  const queryClient = useQueryClient();
  const { data: articlesList = [], isLoading } = useQuery<Article[]>({
    queryKey: ["portal-articles"],
    queryFn: async () => {
      const res = await fetch("/api/portal/articles", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  const [previewArticle, setPreviewArticle] = useState<{ id: string; title: string; content: string; slug: string; metaDescription: string } | null>(null);

  const approveMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/portal/articles/${id}/approve`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portal-articles"] }),
  });

  const rejectMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/portal/articles/${id}/reject`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portal-articles"] }),
  });

  const loadPreview = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/portal/articles/${id}`, { credentials: "include" });
      if (!res.ok) throw new Error();
      const data = await res.json();
      const cleanContent = DOMPurify.sanitize(data.content || "", { ALLOWED_TAGS: ["p", "h1", "h2", "h3", "h4", "h5", "h6", "br", "strong", "em", "b", "i", "u", "a", "ul", "ol", "li", "blockquote", "img", "span", "div", "table", "thead", "tbody", "tr", "th", "td", "figure", "figcaption", "pre", "code"], ALLOWED_ATTR: ["href", "src", "alt", "title", "class", "target", "rel", "width", "height"] });
      setPreviewArticle({ id: data.id, title: data.title, content: cleanContent, slug: data.slug, metaDescription: data.metaDescription || "" });
    } catch {
      setPreviewArticle(null);
    }
  }, []);

  if (isLoading) return <LoadingSpinner />;

  const statusColors: Record<string, string> = {
    published: "bg-emerald-900/50 text-emerald-400",
    draft: "bg-zinc-800 text-zinc-400",
    review: "bg-amber-900/50 text-amber-400",
    scheduled: "bg-blue-900/50 text-blue-400",
  };

  const statusLabels: Record<string, string> = {
    published: "Publisert",
    draft: "Utkast",
    review: "Til godkjenning",
    scheduled: "Planlagt",
  };

  return (
    <div className="p-4 pb-24" data-testid="portal-artikler">
      <h2 className="text-lg font-bold text-white mb-4">Artikler</h2>

      <div className="grid grid-cols-3 gap-3 mb-5">
        <KPICard label="Totalt" value={String(articlesList.length)} />
        <KPICard label="Publisert" value={String(articlesList.filter(a => a.status === "published").length)} />
        <KPICard label="Utkast" value={String(articlesList.filter(a => a.status === "draft").length)} />
      </div>

      <div className="space-y-3">
        {articlesList.map(article => (
          <div key={article.id} className="bg-zinc-900 border border-zinc-800 rounded-lg p-4" data-testid={`card-article-${article.id}`}>
            <div className="flex items-start justify-between mb-2">
              <h3 className="text-white text-sm font-medium leading-tight flex-1 mr-2">{article.title}</h3>
              <span className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 ${statusColors[article.status] || "bg-zinc-800 text-zinc-400"}`}>
                {statusLabels[article.status] || article.status}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-zinc-500 mb-2">
              <span>{fmtDate(article.createdAt)}</span>
              <span>{article.views} visninger</span>
              {article.reviewStatus && <span className="text-amber-400">{article.reviewStatus}</span>}
            </div>
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <button
                onClick={() => loadPreview(article.id)}
                className="text-[11px] text-[#D4AF37] border border-[#D4AF37]/30 px-3 py-1.5 rounded"
                data-testid={`button-preview-${article.id}`}
              >
                Forhåndsvis
              </button>
              {(article.status === "draft" || article.status === "review") && (
                <>
                  <button
                    onClick={() => approveMutation.mutate(article.id)}
                    disabled={approveMutation.isPending}
                    className="text-[11px] bg-emerald-900/50 text-emerald-400 px-3 py-1.5 rounded"
                    data-testid={`button-approve-${article.id}`}
                  >
                    Godkjenn
                  </button>
                  <button
                    onClick={() => rejectMutation.mutate(article.id)}
                    disabled={rejectMutation.isPending}
                    className="text-[11px] bg-red-900/50 text-red-400 px-3 py-1.5 rounded"
                    data-testid={`button-reject-${article.id}`}
                  >
                    Avvis
                  </button>
                </>
              )}
              {article.slug && (
                <a
                  href={`/artikkel/${article.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-zinc-500 border border-zinc-700 px-3 py-1.5 rounded"
                  data-testid={`link-article-${article.id}`}
                >
                  Åpne
                </a>
              )}
            </div>
          </div>
        ))}
      </div>

      {previewArticle && (
        <div className="fixed inset-0 bg-black/80 z-50 flex flex-col" onClick={() => setPreviewArticle(null)}>
          <div className="flex-1 overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="max-w-lg mx-auto bg-[#0d0d0d] min-h-full">
              <div className="sticky top-0 bg-[#0d0d0d]/95 backdrop-blur border-b border-zinc-800 px-4 py-3 flex items-center justify-between z-10">
                <span className="text-[#D4AF37] text-sm font-medium">Forhåndsvisning</span>
                <button onClick={() => setPreviewArticle(null)} className="text-zinc-400 text-sm" data-testid="button-close-preview">Lukk</button>
              </div>
              <div className="p-4">
                <h1 className="text-xl font-bold text-white mb-3 leading-tight">{previewArticle.title}</h1>
                {previewArticle.metaDescription && (
                  <p className="text-zinc-400 text-sm mb-4 italic">{previewArticle.metaDescription}</p>
                )}
                <div
                  className="prose prose-invert prose-sm max-w-none text-zinc-300"
                  dangerouslySetInnerHTML={{ __html: previewArticle.content }}
                  data-testid="article-preview-content"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

