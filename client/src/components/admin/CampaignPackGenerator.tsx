import { useState, useCallback, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Package, Loader2, Check, X, Copy, Download, ChevronDown, ChevronUp,
  Image as ImageIcon, Video, FileText, Link2, Eye, Sparkles,
} from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";

import { useTranslation } from "react-i18next";
interface PackBrief {
  productFocus: string;
  targetAudience: string;
  campaignGoal: string;
  seasonOrSituation: string;
  platforms: string[];
}

interface PackAngle {
  type: string;
  hook: string;
  recommendedPlatform: string;
  recommendedCTA: string;
}

interface PackPlatformCopy {
  platform: string;
  headline: string;
  primaryText: string;
  description: string;
  callToAction: string;
  utmUrl: string;
  trackingPixelUrl: string;
}

interface PackImageExport {
  format: string;
  imageUrl: string;
  width: number;
  height: number;
}

interface PackVideo {
  format: string;
  videoUrl: string;
  width: number;
  height: number;
  durationSec: number;
}

interface CampaignPack {
  id: string;
  brief: PackBrief;
  status: string;
  progress: number;
  statusMessage: string;
  angles: PackAngle[];
  platformCopy: PackPlatformCopy[];
  mainImageUrl: string | null;
  imageExports: PackImageExport[];
  videos: PackVideo[];
  error: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface Campaign {
  id: string;
  name: string;
}

const PLATFORM_OPTIONS = [
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
  { value: "vg", label: "VG Native" },
  { value: "google", label: "Google" },
  { value: "tiktok", label: "TikTok" },
];

function CopyBtn({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      className="inline-flex items-center gap-1 text-[11px] text-stone-500 hover:text-[#D4AF37] transition-colors"
      data-testid={`button-copy-pack-${label || "text"}`}
    >
      {copied ? <Check size={11} className="text-[#D4AF37]" /> : <Copy size={11} />}
      {copied ? "Kopiert!" : "Kopier"}
    </button>
  );
}

function ProgressBar({ progress, message }: { progress: number; message: string }) {
  return (
    <div className="space-y-2" data-testid="pack-progress">
      <div className="flex items-center justify-between text-xs">
        <span className="text-stone-600 font-medium">{message}</span>
        <span className="text-stone-400">{progress}%</span>
      </div>
      <div className="w-full h-1.5 bg-stone-100 overflow-hidden">
        <div
          className="h-full bg-[#D4AF37] transition-all duration-500"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}

function PlatformCopyCard({ copy }: { copy: PackPlatformCopy }) {
  const [expanded, setExpanded] = useState(false);
  const fullText = [
    `Overskrift: ${copy.headline}`,
    `Tekst: ${copy.primaryText}`,
    `Beskrivelse: ${copy.description}`,
    `CTA: ${copy.callToAction}`,
    `UTM: ${copy.utmUrl}`,
    `Piksel: ${copy.trackingPixelUrl}`,
  ].join("\n");

  return (
    <div className="border border-stone-200 bg-white p-3" data-testid={`pack-copy-${copy.platform}`}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-bold text-stone-700 uppercase">{copy.platform}</span>
        <div className="flex items-center gap-2">
          <CopyBtn text={fullText} label={copy.platform} />
          <button
            onClick={() => setExpanded(!expanded)}
            className="text-stone-400 hover:text-stone-600"
            data-testid={`toggle-copy-${copy.platform}`}
          >
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>
      <p className="text-xs font-medium text-stone-800 mb-1">{copy.headline}</p>
      <p className="text-[11px] text-stone-600 line-clamp-2">{copy.primaryText}</p>
      {expanded && (
        <div className="mt-2 pt-2 border-t border-stone-100 space-y-1.5">
          {copy.description && (
            <div>
              <span className="text-[10px] text-stone-400">Beskrivelse:</span>
              <p className="text-[11px] text-stone-600">{copy.description}</p>
            </div>
          )}
          <div>
            <span className="text-[10px] text-stone-400">CTA:</span>
            <p className="text-[11px] text-stone-700 font-medium">{copy.callToAction}</p>
          </div>
          <div>
            <span className="text-[10px] text-stone-400">UTM-lenke:</span>
            <div className="flex items-center gap-1">
              <p className="text-[10px] text-stone-500 font-mono truncate flex-1">{copy.utmUrl}</p>
              <CopyBtn text={copy.utmUrl} label={`utm-${copy.platform}`} />
            </div>
          </div>
          <div>
            <span className="text-[10px] text-stone-400">Tracking-piksel:</span>
            <p className="text-[10px] text-stone-500 font-mono">{copy.trackingPixelUrl}</p>
          </div>
        </div>
      )}
    </div>
  );
}

export function CampaignPackGenerator({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [brief, setBrief] = useState<PackBrief>({
    productFocus: "Ditt Produkt er et norsk premium betakarotentilskudd med betakaroten (20mg), kollagen (300mg), vitamin C, E, sink og biotin. Gir naturlig gyllen glød innenfra.",
    targetAudience: "Norske kvinner 25–55 år som ønsker naturlig solbrun glød uten sol/solarium",
    campaignGoal: "",
    seasonOrSituation: "",
    platforms: ["facebook", "vg", "google", "tiktok"],
  });
  const [jobId, setJobId] = useState<string | null>(null);
  const [pack, setPack] = useState<CampaignPack | null>(null);
  const [activeTab, setActiveTab] = useState<"copy" | "images" | "videos">("copy");
  const [activePlatformFilter, setActivePlatformFilter] = useState<string | null>(null);
  const [saveCampaignId, setSaveCampaignId] = useState("");

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const startMutation = useMutation({
    mutationFn: async (b: PackBrief) => {
      return apiRequest<{ jobId: string }>("/api/admin/ads/campaign-pack/generate", {
        method: "POST",
        body: JSON.stringify(b),
        headers: { "Content-Type": "application/json" },
      });
    },
    onSuccess: (data) => {
      setJobId(data.jobId);
    },
  });

  const { data: statusData } = useQuery<{ status: string; progress: number; statusMessage: string; error: string | null }>({
    queryKey: ["/api/admin/ads/campaign-pack/status", jobId],
    queryFn: () => apiRequest(`/api/admin/ads/campaign-pack/status/${jobId}`),
    enabled: !!jobId && !pack,
    refetchInterval: 2000,
  });

  const [packFetchError, setPackFetchError] = useState<string | null>(null);

  useEffect(() => {
    if (statusData?.status === "completed" && jobId && !pack) {
      apiRequest<CampaignPack>(`/api/admin/ads/campaign-pack/${jobId}`)
        .then(setPack)
        .catch((err: Error) => {
          console.error("[CampaignPack] Failed to fetch pack:", err);
          setPackFetchError(err.message || "Kunne ikke hente pakken");
        });
    }
  }, [statusData?.status, jobId, pack]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      return apiRequest<{ campaignId: string; variantsCreated: number }>(
        `/api/admin/ads/campaign-pack/${jobId}/save`,
        {
          method: "POST",
          body: JSON.stringify({ campaignId: saveCampaignId || undefined, createNew: !saveCampaignId }),
          headers: { "Content-Type": "application/json" },
        }
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
    },
  });

  const togglePlatform = useCallback((platform: string) => {
    setBrief((prev) => {
      const has = prev.platforms.includes(platform);
      return { ...prev, platforms: has ? prev.platforms.filter((p) => p !== platform) : [...prev.platforms, platform] };
    });
  }, []);

  const filteredCopy = pack?.platformCopy.filter((c) => !activePlatformFilter || c.platform === activePlatformFilter) || [];

  const platformsInCopy = pack ? [...new Set(pack.platformCopy.map((c) => c.platform))] : [];

  const isGenerating = !!jobId && !pack && !packFetchError && statusData?.status !== "failed";
  const hasFailed = statusData?.status === "failed" || !!packFetchError;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" data-testid="campaign-pack-overlay">
      <div className="bg-white border border-stone-200 w-full max-w-3xl mx-4 max-h-[92vh] overflow-y-auto" data-testid="campaign-pack-dialog">
        <div className="flex items-center justify-between p-4 border-b border-stone-200 sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2">
            <Package size={16} className="text-[#D4AF37]" />
            <h3 className="text-sm font-bold text-stone-900">Kampanjepakke</h3>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-stone-100 transition-colors" data-testid="button-close-pack">
            <X size={16} className="text-stone-400" />
          </button>
        </div>

        {!jobId && !pack && (
          <div className="p-5 space-y-4" data-testid="pack-brief-form">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Produktfokus</label>
              <textarea
                value={brief.productFocus}
                onChange={(e) => setBrief({ ...brief, productFocus: e.target.value })}
                rows={2}
                className="w-full border border-stone-200 px-3 py-2 text-sm resize-none focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-pack-product"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">{"Målgruppe"}</label>
              <input
                value={brief.targetAudience}
                onChange={(e) => setBrief({ ...brief, targetAudience: e.target.value })}
                className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-pack-audience"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">{"Kampanjemål"}</label>
              <input
                value={brief.campaignGoal}
                onChange={(e) => setBrief({ ...brief, campaignGoal: e.target.value })}
                placeholder={"F.eks. Sommerkampanje — øke salg 40%"}
                className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-pack-goal"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Sesong / Situasjon (valgfritt)</label>
              <input
                value={brief.seasonOrSituation}
                onChange={(e) => setBrief({ ...brief, seasonOrSituation: e.target.value })}
                placeholder="F.eks. Sommer 2025, ferie, bryllup"
                className="w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:border-[#D4AF37]"
                data-testid="input-pack-season"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-2">Plattformer</label>
              <div className="flex flex-wrap gap-2">
                {PLATFORM_OPTIONS.map((p) => (
                  <button
                    key={p.value}
                    onClick={() => togglePlatform(p.value)}
                    className={`px-3 py-1.5 text-xs border transition-colors ${
                      brief.platforms.includes(p.value)
                        ? "border-[#D4AF37] bg-[#D4AF37]/10 text-[#C4A030] font-medium"
                        : "border-stone-200 text-stone-600 hover:border-stone-300"
                    }`}
                    data-testid={`toggle-platform-${p.value}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            {startMutation.isError && (
              <p className="text-xs text-stone-500" data-testid="text-pack-error">
                {(startMutation.error as Error)?.message || "Noe gikk galt"}
              </p>
            )}
            <button
              onClick={() => startMutation.mutate(brief)}
              disabled={!brief.campaignGoal.trim() || brief.platforms.length === 0 || startMutation.isPending}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors disabled:opacity-50"
              data-testid="button-generate-pack"
            >
              {startMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Package size={14} />}
              Generer kampanjepakke
            </button>
            <p className="text-[10px] text-stone-400 text-center">
              Genererer 3 AI-vinklinger med kopitekst for alle plattformer, 1 hovedbilde i 5 formater, og 2 Ken Burns-videoer.
            </p>
          </div>
        )}

        {isGenerating && statusData && (
          <div className="p-6 space-y-4" data-testid="pack-generating">
            <div className="flex items-center gap-3 mb-2">
              <Loader2 size={20} className="animate-spin text-[#D4AF37]" />
              <span className="text-sm font-medium text-stone-700">Genererer kampanjepakke...</span>
            </div>
            <ProgressBar progress={statusData.progress} message={statusData.statusMessage} />
            <p className="text-[10px] text-stone-400 text-center">{"Dette kan ta 2–5 minutter. Du kan la vinduet stå åpent."}</p>
          </div>
        )}

        {hasFailed && (
          <div className="p-6 space-y-4" data-testid="pack-failed">
            <p className="text-sm text-stone-600">Pakkegenerering feilet: {packFetchError || statusData?.error || "Ukjent feil"}</p>
            <button
              onClick={() => { setJobId(null); setPack(null); setPackFetchError(null); }}
              className="px-4 py-2 text-xs font-medium border border-stone-200 hover:bg-stone-50 transition-colors"
              data-testid="button-retry-pack"
            >
              {"Prøv igjen"}
            </button>
          </div>
        )}

        {pack && pack.status === "completed" && (
          <div className="p-5 space-y-4" data-testid="pack-result">
            <div className="flex items-center gap-2 p-2.5 bg-stone-50 border border-stone-200">
              <Check size={14} className="text-[#D4AF37]" />
              <span className="text-xs font-medium text-stone-700">
                Kampanjepakke klar — {pack.angles.length} vinklinger, {pack.platformCopy.length} tekstvarianter, {pack.imageExports.length} bildeformater, {pack.videos.length} videoer
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => window.open(`/api/admin/ads/campaign-pack/${pack.id}/download`, "_blank")}
                className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
                data-testid="button-download-pack"
              >
                <Download size={12} /> Last ned pakke (ZIP)
              </button>
            </div>

            <div className="border border-stone-200 p-3">
              <h4 className="text-[11px] font-bold text-stone-700 uppercase tracking-wide mb-2">Vinklinger</h4>
              <div className="space-y-2">
                {pack.angles.map((a, i) => (
                  <div key={i} className="flex items-start gap-2 p-2 bg-stone-50 border border-stone-100" data-testid={`pack-angle-${i}`}>
                    <Sparkles size={12} className="text-[#D4AF37] mt-0.5 shrink-0" />
                    <div>
                      <span className="text-[10px] font-medium text-stone-700">{a.type}</span>
                      <p className="text-[11px] text-stone-600 mt-0.5">{a.hook}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-0 border border-stone-200">
              {([
                { key: "copy", label: "Kopitekst", icon: <FileText size={12} /> },
                { key: "images", label: "Bilder", icon: <ImageIcon size={12} /> },
                { key: "videos", label: "Videoer", icon: <Video size={12} /> },
              ] as const).map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium border-r border-stone-200 last:border-r-0 transition-colors ${
                    activeTab === tab.key ? "bg-[#D4AF37] text-[#1C1C1C]" : "bg-white text-stone-500 hover:bg-stone-50"
                  }`}
                  data-testid={`tab-pack-${tab.key}`}
                >
                  {tab.icon} {tab.label}
                </button>
              ))}
            </div>

            {activeTab === "copy" && (
              <div className="space-y-3" data-testid="pack-copy-section">
                {platformsInCopy.length > 1 && (
                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      onClick={() => setActivePlatformFilter(null)}
                      className={`px-2.5 py-1 text-[10px] border transition-colors ${!activePlatformFilter ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-500 border-stone-200"}`}
                      data-testid="filter-platform-all"
                    >
                      Alle
                    </button>
                    {platformsInCopy.map((p) => (
                      <button
                        key={p}
                        onClick={() => setActivePlatformFilter(p)}
                        className={`px-2.5 py-1 text-[10px] border transition-colors ${activePlatformFilter === p ? "bg-stone-900 text-white border-stone-900" : "bg-white text-stone-500 border-stone-200"}`}
                        data-testid={`filter-platform-${p}`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                )}
                {filteredCopy.map((c, i) => (
                  <PlatformCopyCard key={`${c.platform}-${i}`} copy={c} />
                ))}
              </div>
            )}

            {activeTab === "images" && (
              <div className="space-y-3" data-testid="pack-images-section">
                {pack.mainImageUrl && (
                  <div className="border border-stone-200 p-3">
                    <p className="text-[11px] font-medium text-stone-600 mb-2">Hovedbilde</p>
                    <img src={pack.mainImageUrl} alt="Hovedbilde" className="w-full max-w-xs border border-stone-200" data-testid="img-pack-main" />
                  </div>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {pack.imageExports.map((exp, i) => (
                    <div key={i} className="border border-stone-200 p-2 bg-white" data-testid={`pack-export-${exp.format}`}>
                      <img src={exp.imageUrl} alt={exp.format} className="w-full border border-stone-100 mb-1" />
                      <p className="text-[10px] text-stone-600 font-medium">{exp.format}</p>
                      <p className="text-[9px] text-stone-400">{exp.width}x{exp.height}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === "videos" && (
              <div className="space-y-3" data-testid="pack-videos-section">
                {pack.videos.length === 0 ? (
                  <p className="text-xs text-stone-400">Ingen videoer generert</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {pack.videos.map((v, i) => (
                      <div key={i} className="border border-stone-200 p-3" data-testid={`pack-video-${v.format.replace(":", "x")}`}>
                        <video
                          src={v.videoUrl}
                          controls
                          className="w-full border border-stone-100 mb-2"
                          style={{ maxHeight: v.format === "9:16" ? 300 : 200 }}
                        />
                        <p className="text-[11px] font-medium text-stone-700">{v.format} ({v.width}x{v.height})</p>
                        <p className="text-[10px] text-stone-400">{v.durationSec}s Ken Burns</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="border border-stone-200 p-4">
              <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wide mb-3">{"Lagre til kampanje"}</h4>
              <div className="flex items-center gap-2 mb-3">
                <select
                  value={saveCampaignId}
                  onChange={(e) => setSaveCampaignId(e.target.value)}
                  className="flex-1 text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
                  data-testid="select-save-campaign"
                >
                  <option value="">{"Opprett ny kampanje"}</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <button
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending}
                  className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-stone-900 text-white hover:bg-stone-700 disabled:opacity-50 transition-colors"
                  data-testid="button-save-pack"
                >
                  {saveMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  {"Lagre"}
                </button>
              </div>
              {saveMutation.isSuccess && (
                <p className="text-xs text-[#D4AF37]" data-testid="text-save-success">
                  {(saveMutation.data as any)?.variantsCreated || 0} varianter lagret til kampanje
                </p>
              )}
              {saveMutation.isError && (
                <p className="text-xs text-stone-500" data-testid="text-save-error">
                  {(saveMutation.error as Error)?.message || "Lagring feilet"}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
