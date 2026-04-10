import { useState, useEffect, useCallback, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import DOMPurify from "dompurify";

type PortalModule = "kampanjer" | "artikler" | "salg" | "svindel" | "varsler";

interface PortalSession {
  authenticated: boolean;
  userId?: string;
  modules?: PortalModule[];
}

interface Campaign {
  id: string;
  name: string;
  status: string;
  platform: string;
  objective: string;
  totalImpressions: number;
  totalClicks: number;
  totalSpend: number;
  totalConversions: number;
  totalRevenue: number;
  ctr: string;
  roas: string;
  variantCount: number;
  createdAt: string;
}

interface Article {
  id: string;
  title: string;
  slug: string;
  status: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  views: number;
  reviewStatus: string | null;
  createdAt: string;
}

interface SalesData {
  totalOrders: number;
  totalRevenue: number;
  completedCount: number;
  conversionRate: string;
  orders: Array<{
    id: string;
    firstName: string;
    lastName: string;
    orderValue: number;
    status: string;
    createdAt: string;
  }>;
}

interface FraudOrder {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  orderValue: number;
  fraudScore: number;
  fraudFlags: string | null;
  fraudReviewed: boolean;
  status: string;
  createdAt: string;
}

interface AlertConfig {
  id: string;
  campaignId: string;
  kpiType: string;
  operator: string;
  threshold: number;
  alertLevel: string;
  active: boolean;
  createdAt: string;
}

interface AlertEvent {
  id: string;
  campaignId: string;
  kpiType: string;
  actualValue: number;
  threshold: number;
  operator: string;
  alertLevel: string;
  read: boolean;
  createdAt: string;
}

const MODULE_LABELS: Record<PortalModule, string> = {
  kampanjer: "Kampanjer",
  artikler: "Artikler",
  salg: "Salg",
  svindel: "Svindel",
  varsler: "Varsler",
};

const MODULE_ICONS: Record<PortalModule, string> = {
  kampanjer: "M11 3.055A9.001 9.001 0 1 0 20.945 13H11V3.055Z M20.488 11H13V3.512A9.025 9.025 0 0 1 20.488 11Z",
  artikler: "M19 5h-14a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm-14 2h14v3H5V7Zm0 10v-5h14v5H5Z",
  salg: "M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-8 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  svindel: "M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z",
  varsler: "M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0",
};

function fmtCurrency(val: number) {
  return val >= 1000 ? `${(val / 1000).toFixed(1)}k kr` : `${val} kr`;
}

function fmtDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}

function PortalLogin({ onLogin }: { onLogin: (modules: PortalModule[]) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/portal/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Innlogging feilet");
        return;
      }
      onLogin(data.modules);
    } catch {
      setError("Nettverksfeil");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0d0d0d] flex items-center justify-center px-4" data-testid="portal-login">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-serif text-[#D4AF37] tracking-wider">Royal Tan</h1>
          <p className="text-zinc-500 text-sm mt-1">Mobilportal</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="email"
            placeholder="E-post"
            value={email}
            onChange={e => setEmail(e.target.value)}
            className="w-full px-4 py-3 bg-zinc-900 border border-zinc-800 text-white rounded-lg focus:border-[#D4AF37] focus:outline-none text-sm"
            data-testid="input-portal-email"
            required
          />
          <input
            type="password"
            placeholder="Passord"
            value={password}
            onChange={e => setPassword(e.target.value)}
            className="w-full px-4 py-3 bg-zinc-900 border border-zinc-800 text-white rounded-lg focus:border-[#D4AF37] focus:outline-none text-sm"
            data-testid="input-portal-password"
            required
          />
          {error && <p className="text-red-400 text-xs text-center" data-testid="text-login-error">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-[#D4AF37] text-[#0d0d0d] font-semibold rounded-lg disabled:opacity-50 text-sm"
            data-testid="button-portal-login"
          >
            {loading ? "Logger inn..." : "Logg inn"}
          </button>
        </form>
      </div>
    </div>
  );
}

function KampanjerView() {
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
        <KPICard label="Totalt forbruk" value={fmtCurrency(campaigns.reduce((s, c) => s + c.totalSpend, 0))} />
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
              <div><span className="text-zinc-500">Forbruk</span><br /><span className="text-white">{fmtCurrency(c.totalSpend)}</span></div>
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
                          <div><span className="text-zinc-500">Kost.</span> <span className="text-white">{fmtCurrency(v.spend || 0)}</span></div>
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

function ArtiklerView() {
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

function SalgView() {
  const { data, isLoading } = useQuery<SalesData>({
    queryKey: ["portal-sales"],
    queryFn: async () => {
      const res = await fetch("/api/portal/sales", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  if (isLoading || !data) return <LoadingSpinner />;

  const statusColors: Record<string, string> = {
    completed: "text-emerald-400",
    processing: "text-blue-400",
    pending: "text-amber-400",
    cancelled: "text-red-400",
    failed: "text-red-400",
    "on-hold": "text-zinc-400",
  };

  return (
    <div className="p-4 pb-24" data-testid="portal-salg">
      <h2 className="text-lg font-bold text-white mb-4">Salg</h2>

      <div className="grid grid-cols-2 gap-3 mb-5">
        <KPICard label="Ordrer (30d)" value={String(data.totalOrders)} />
        <KPICard label="Omsetning" value={fmtCurrency(data.totalRevenue)} />
        <KPICard label="Fullført" value={String(data.completedCount)} />
        <KPICard label="Konv.rate" value={`${data.conversionRate}%`} />
      </div>

      <h3 className="text-sm font-medium text-zinc-400 mb-3">Siste ordrer</h3>
      <div className="space-y-2">
        {data.orders.slice(0, 20).map(order => (
          <div key={order.id} className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-3" data-testid={`row-order-${order.id}`}>
            <div>
              <span className="text-white text-sm">{order.firstName} {order.lastName}</span>
              <span className="text-zinc-500 text-[11px] ml-2">{fmtDate(order.createdAt)}</span>
            </div>
            <div className="text-right">
              <span className="text-[#D4AF37] text-sm font-medium">{order.orderValue} kr</span>
              <span className={`block text-[10px] ${statusColors[order.status] || "text-zinc-400"}`}>{order.status}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SvindelView() {
  const queryClient = useQueryClient();
  const { data: fraudOrders = [], isLoading } = useQuery<FraudOrder[]>({
    queryKey: ["portal-fraud"],
    queryFn: async () => {
      const res = await fetch("/api/portal/fraud", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  const markReviewedMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/portal/fraud/${id}/reviewed`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portal-fraud"] }),
  });

  if (isLoading) return <LoadingSpinner />;

  const scoreColor = (score: number) => {
    if (score >= 70) return "text-red-400";
    if (score >= 40) return "text-amber-400";
    return "text-emerald-400";
  };

  return (
    <div className="p-4 pb-24" data-testid="portal-svindel">
      <h2 className="text-lg font-bold text-white mb-4">Svindeloversikt</h2>

      <div className="grid grid-cols-3 gap-3 mb-5">
        <KPICard label="Flagget" value={String(fraudOrders.length)} />
        <KPICard label="Gjennomgått" value={String(fraudOrders.filter(o => o.fraudReviewed).length)} />
        <KPICard label="Ubehandlet" value={String(fraudOrders.filter(o => !o.fraudReviewed).length)} />
      </div>

      <div className="space-y-3">
        {fraudOrders.map(order => {
          let flags: string[] = [];
          try { flags = order.fraudFlags ? JSON.parse(order.fraudFlags) : []; } catch {}
          return (
            <div key={order.id} className="bg-zinc-900 border border-zinc-800 rounded-lg p-4" data-testid={`card-fraud-${order.id}`}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-white text-sm font-medium">{order.firstName} {order.lastName}</span>
                <span className={`text-lg font-bold ${scoreColor(order.fraudScore)}`}>{order.fraudScore}</span>
              </div>
              <div className="text-[11px] text-zinc-500 mb-2">
                {order.email} · {order.phone} · {order.orderValue} kr
              </div>
              {flags.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2">
                  {flags.map((f, i) => (
                    <span key={i} className="text-[10px] bg-red-900/30 text-red-400 px-2 py-0.5 rounded">{f}</span>
                  ))}
                </div>
              )}
              <div className="flex items-center justify-between mt-2">
                <span className="text-[11px] text-zinc-500">{fmtDate(order.createdAt)}</span>
                {order.fraudReviewed ? (
                  <span className="text-[11px] text-emerald-400">Gjennomgått</span>
                ) : (
                  <button
                    onClick={() => markReviewedMutation.mutate(order.id)}
                    disabled={markReviewedMutation.isPending}
                    className="text-[11px] bg-zinc-800 text-zinc-300 px-3 py-1.5 rounded"
                    data-testid={`button-review-${order.id}`}
                  >
                    Marker gjennomgått
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {fraudOrders.length === 0 && <p className="text-zinc-500 text-sm text-center py-8">Ingen flaggede ordrer</p>}
      </div>
    </div>
  );
}

function VarslerView() {
  const queryClient = useQueryClient();

  const { data: alertConfigs = [] } = useQuery<AlertConfig[]>({
    queryKey: ["portal-alert-configs"],
    queryFn: async () => {
      const res = await fetch("/api/portal/alerts/config", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  const { data: alertHistory = [], isLoading } = useQuery<AlertEvent[]>({
    queryKey: ["portal-alert-history"],
    queryFn: async () => {
      const res = await fetch("/api/portal/alerts/history", { credentials: "include" });
      if (!res.ok) throw new Error();
      return res.json();
    },
  });

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["portal-campaigns"],
    queryFn: async () => {
      const res = await fetch("/api/portal/campaigns", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const [showForm, setShowForm] = useState(false);
  const [newAlert, setNewAlert] = useState({
    campaignId: "",
    kpiType: "ctr" as string,
    operator: "over" as string,
    threshold: 0,
    alertLevel: "info" as string,
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/portal/alerts/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newAlert),
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portal-alert-configs"] });
      setShowForm(false);
      setNewAlert({ campaignId: "", kpiType: "ctr", operator: "over", threshold: 0, alertLevel: "info" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/portal/alerts/config/${id}`, { method: "DELETE", credentials: "include" });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portal-alert-configs"] }),
  });

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/portal/alerts/events/${id}/read`, { method: "POST", credentials: "include" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["portal-alert-history"] });
      queryClient.invalidateQueries({ queryKey: ["portal-unread-count"] });
    },
  });

  const alertLevelColors: Record<string, string> = {
    kritisk: "border-red-800 bg-red-900/20",
    advarsel: "border-amber-800 bg-amber-900/20",
    info: "border-blue-800 bg-blue-900/20",
  };

  const kpiLabels: Record<string, string> = {
    ctr: "CTR (%)",
    cpa: "CPA (kr)",
    roas: "ROAS (x)",
    spend: "Forbruk (kr)",
    clicks: "Klikk",
    sales: "Salg",
  };

  if (isLoading) return <LoadingSpinner />;

  return (
    <div className="p-4 pb-24" data-testid="portal-varsler">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold text-white">Varsler</h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="text-xs bg-[#D4AF37] text-[#0d0d0d] px-3 py-1.5 rounded-lg font-medium"
          data-testid="button-new-alert"
        >
          + Nytt varsel
        </button>
      </div>

      {showForm && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 mb-4" data-testid="form-new-alert">
          <div className="space-y-3">
            <div>
              <label className="text-[11px] text-zinc-400 block mb-1">Kampanje</label>
              <select
                value={newAlert.campaignId}
                onChange={e => setNewAlert(p => ({ ...p, campaignId: e.target.value }))}
                className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                data-testid="select-alert-campaign"
              >
                <option value="">Velg kampanje</option>
                {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">KPI</label>
                <select
                  value={newAlert.kpiType}
                  onChange={e => setNewAlert(p => ({ ...p, kpiType: e.target.value }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="select-alert-kpi"
                >
                  {Object.entries(kpiLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Operator</label>
                <select
                  value={newAlert.operator}
                  onChange={e => setNewAlert(p => ({ ...p, operator: e.target.value }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="select-alert-operator"
                >
                  <option value="over">Over</option>
                  <option value="under">Under</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Terskel</label>
                <input
                  type="number"
                  value={newAlert.threshold}
                  onChange={e => setNewAlert(p => ({ ...p, threshold: parseFloat(e.target.value) || 0 }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="input-alert-threshold"
                />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Nivå</label>
                <select
                  value={newAlert.alertLevel}
                  onChange={e => setNewAlert(p => ({ ...p, alertLevel: e.target.value }))}
                  className="w-full bg-zinc-800 text-white text-sm rounded px-3 py-2 border border-zinc-700"
                  data-testid="select-alert-level"
                >
                  <option value="info">Info</option>
                  <option value="advarsel">Advarsel</option>
                  <option value="kritisk">Kritisk</option>
                </select>
              </div>
            </div>
            <button
              onClick={() => createMutation.mutate()}
              disabled={!newAlert.campaignId || createMutation.isPending}
              className="w-full py-2.5 bg-[#D4AF37] text-[#0d0d0d] font-medium rounded-lg text-sm disabled:opacity-50"
              data-testid="button-save-alert"
            >
              {createMutation.isPending ? "Lagrer..." : "Opprett varsel"}
            </button>
          </div>
        </div>
      )}

      {alertConfigs.length > 0 && (
        <div className="mb-6">
          <h3 className="text-sm text-zinc-400 font-medium mb-2">Aktive varsler</h3>
          <div className="space-y-2">
            {alertConfigs.map(config => (
              <div key={config.id} className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-lg px-4 py-3" data-testid={`config-alert-${config.id}`}>
                <div className="text-sm">
                  <span className="text-white">{kpiLabels[config.kpiType] || config.kpiType}</span>
                  <span className="text-zinc-500 mx-1">{config.operator === "over" ? ">" : "<"}</span>
                  <span className="text-[#D4AF37]">{config.threshold}</span>
                  <span className={`ml-2 text-[10px] px-1.5 py-0.5 rounded ${config.alertLevel === "kritisk" ? "bg-red-900/50 text-red-400" : config.alertLevel === "advarsel" ? "bg-amber-900/50 text-amber-400" : "bg-blue-900/50 text-blue-400"}`}>
                    {config.alertLevel}
                  </span>
                </div>
                <button
                  onClick={() => deleteMutation.mutate(config.id)}
                  className="text-zinc-600 text-xs hover:text-red-400"
                  data-testid={`button-delete-alert-${config.id}`}
                >
                  Slett
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <h3 className="text-sm text-zinc-400 font-medium mb-2">Varselhistorikk</h3>
      <div className="space-y-2">
        {alertHistory.map(event => (
          <div
            key={event.id}
            className={`border rounded-lg px-4 py-3 ${event.read ? "bg-zinc-900/50 border-zinc-800/50" : alertLevelColors[event.alertLevel] || "border-zinc-800 bg-zinc-900"}`}
            data-testid={`event-alert-${event.id}`}
            onClick={() => !event.read && markReadMutation.mutate(event.id)}
          >
            <div className="flex items-center justify-between text-sm">
              <span className="text-white">
                {kpiLabels[event.kpiType] || event.kpiType}: <strong className="text-[#D4AF37]">{Math.round(event.actualValue * 100) / 100}</strong>
                <span className="text-zinc-500 mx-1">({event.operator === "over" ? ">" : "<"} {event.threshold})</span>
              </span>
              {!event.read && <span className="w-2 h-2 rounded-full bg-[#D4AF37]" />}
            </div>
            <span className="text-[11px] text-zinc-500">{fmtDate(event.createdAt)}</span>
          </div>
        ))}
        {alertHistory.length === 0 && <p className="text-zinc-500 text-sm text-center py-8">Ingen varsler ennå</p>}
      </div>
    </div>
  );
}

function KPICard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-3">
      <p className="text-[10px] text-zinc-500 uppercase tracking-wider">{label}</p>
      <p className="text-lg font-bold text-white mt-0.5">{value}</p>
    </div>
  );
}

function LoadingSpinner() {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="w-8 h-8 border-2 border-zinc-700 border-t-[#D4AF37] rounded-full animate-spin" />
    </div>
  );
}

const MODULE_VIEWS: Record<PortalModule, React.FC> = {
  kampanjer: KampanjerView,
  artikler: ArtiklerView,
  salg: SalgView,
  svindel: SvindelView,
  varsler: VarslerView,
};

function usePortalPWA() {
  const injected = useRef(false);
  useEffect(() => {
    if (injected.current) return;
    injected.current = true;
    let link = document.querySelector('link[rel="manifest"][data-portal]') as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement("link");
      link.rel = "manifest";
      link.setAttribute("data-portal", "true");
      link.href = "/portal-manifest.json";
      document.head.appendChild(link);
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", "#D4AF37");
    const viewport = document.querySelector('meta[name="viewport"]');
    if (viewport) viewport.setAttribute("content", "width=device-width, initial-scale=1.0, viewport-fit=cover");
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/portal-sw.js", { scope: "/app/" }).catch(() => {});
    }
    return () => {
      if (link) link.remove();
    };
  }, []);
}

export default function PortalApp() {
  usePortalPWA();
  const [session, setSession] = useState<PortalSession | null>(null);
  const [activeModule, setActiveModule] = useState<PortalModule | null>(null);

  useEffect(() => {
    fetch("/api/portal/session", { credentials: "include" })
      .then(res => res.json())
      .then((data: PortalSession) => {
        setSession(data);
        if (data.authenticated && data.modules && data.modules.length > 0) {
          setActiveModule(data.modules[0]);
        }
      })
      .catch(() => setSession({ authenticated: false }));
  }, []);

  const handleLogin = useCallback((modules: PortalModule[]) => {
    setSession({ authenticated: true, modules });
    if (modules.length > 0) setActiveModule(modules[0]);
  }, []);

  const handleLogout = useCallback(async () => {
    await fetch("/api/portal/logout", { method: "POST", credentials: "include" });
    setSession({ authenticated: false });
    setActiveModule(null);
  }, []);

  const { data: unreadCount } = useQuery<{ count: number }>({
    queryKey: ["portal-unread-count"],
    queryFn: async () => {
      const res = await fetch("/api/portal/alerts/unread-count", { credentials: "include" });
      if (!res.ok) return { count: 0 };
      return res.json();
    },
    refetchInterval: 30000,
    enabled: session?.authenticated === true && session.modules?.includes("varsler"),
  });

  if (!session) {
    return (
      <div className="min-h-screen bg-[#0d0d0d] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-zinc-700 border-t-[#D4AF37] rounded-full animate-spin" />
      </div>
    );
  }

  if (!session.authenticated) {
    return <PortalLogin onLogin={handleLogin} />;
  }

  const modules = (session.modules || []) as PortalModule[];
  const ActiveView = activeModule ? MODULE_VIEWS[activeModule] : null;

  return (
    <div className="min-h-screen bg-[#0d0d0d]" data-testid="portal-app">
      <header className="sticky top-0 z-30 bg-[#0d0d0d]/95 backdrop-blur border-b border-zinc-800 px-4 py-3 flex items-center justify-between">
        <div>
          <h1 className="text-[#D4AF37] font-serif text-base tracking-wider">Royal Tan</h1>
          <p className="text-zinc-600 text-[10px]">Portal</p>
        </div>
        <button
          onClick={handleLogout}
          className="text-zinc-500 text-xs hover:text-zinc-300"
          data-testid="button-portal-logout"
        >
          Logg ut
        </button>
      </header>

      <main className="min-h-[calc(100vh-120px)]">
        {ActiveView ? <ActiveView /> : (
          <div className="flex items-center justify-center py-20">
            <p className="text-zinc-500 text-sm">Ingen moduler tildelt</p>
          </div>
        )}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-[#0d0d0d]/95 backdrop-blur border-t border-zinc-800 safe-area-pb" data-testid="portal-bottom-nav">
        <div className="flex items-center justify-around py-2 px-1 max-w-lg mx-auto">
          {modules.map(mod => {
            const isActive = activeModule === mod;
            return (
              <button
                key={mod}
                onClick={() => setActiveModule(mod)}
                className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg transition-colors relative ${isActive ? "text-[#D4AF37]" : "text-zinc-500"}`}
                data-testid={`nav-${mod}`}
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d={MODULE_ICONS[mod]} />
                </svg>
                <span className="text-[9px] font-medium">{MODULE_LABELS[mod]}</span>
                {mod === "varsler" && (unreadCount?.count || 0) > 0 && (
                  <span className="absolute -top-0.5 right-0 w-4 h-4 bg-red-500 text-white text-[8px] font-bold rounded-full flex items-center justify-center" data-testid="badge-unread-alerts">
                    {unreadCount!.count > 9 ? "9+" : unreadCount!.count}
                  </span>
                )}
                {isActive && <span className="absolute -bottom-2 w-8 h-0.5 bg-[#D4AF37] rounded-full" />}
              </button>
            );
          })}
        </div>
      </nav>

      <style>{`
        .safe-area-pb { padding-bottom: env(safe-area-inset-bottom, 8px); }
      `}</style>
    </div>
  );
}
