import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Image, Download, Copy, Check, Loader2, Package,
  MessageSquarePlus, Clock, CheckCircle2, XCircle, Wrench,
  Filter, Link2, Eye, Video, FileText, ChevronDown
} from "lucide-react";
import { portalFetch } from "../lib/queryClient";
import type { PartnerInfo } from "../PartnerPortal";

interface CreativeVariant {
  id: string;
  creativeId: string;
  campaignId: string;
  variantLabel: string;
  headline: string | null;
  primaryText: string | null;
  description: string | null;
  callToAction: string | null;
  imageUrl: string | null;
  trackingUrl: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmContent: string;
  adFormat: string | null;
  bannerSize: string | null;
  placementType: string | null;
  status: string;
  createdAt: string;
}

interface CampaignRef {
  id: string;
  name: string;
  platform: string | null;
  utmSource: string | null;
  utmMedium: string | null;
}

interface VariantRequest {
  id: string;
  partnerId: string;
  campaignId: string;
  campaignName: string;
  description: string;
  status: string;
  adminNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

const STATUS_CONFIG: Record<string, { label: string; icon: typeof Clock; color: string }> = {
  requested: { label: "Forespurt", icon: Clock, color: "text-amber-400" },
  in_progress: { label: "Under arbeid", icon: Wrench, color: "text-blue-400" },
  completed: { label: "Klar", icon: CheckCircle2, color: "text-green-400" },
  rejected: { label: "Avvist", icon: XCircle, color: "text-red-400" },
};

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={handleCopy}
      className="flex items-center gap-1 px-2 py-1 text-[10px] bg-[var(--portal-card-deep)] hover:bg-[var(--portal-border)] text-[var(--portal-text)] rounded transition-colors"
      data-testid={`button-copy-${label}`}
    >
      {copied ? <Check size={10} className="text-green-400" /> : <Copy size={10} />}
      {copied ? "Kopiert!" : `Kopier ${label}`}
    </button>
  );
}

function AssetCard({ variant, campaign }: { variant: CreativeVariant; campaign?: CampaignRef }) {
  const [showDetails, setShowDetails] = useState(false);

  return (
    <div className="bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded-lg overflow-hidden" data-testid={`creative-asset-${variant.id}`}>
      {variant.imageUrl ? (
        <div className="aspect-video bg-black flex items-center justify-center overflow-hidden relative group">
          <img
            src={variant.imageUrl}
            alt={variant.headline || `Variant ${variant.variantLabel}`}
            className="w-full h-full object-cover"
            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
          />
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center">
            <a
              href={variant.imageUrl}
              download
              target="_blank"
              rel="noopener noreferrer"
              className="opacity-0 group-hover:opacity-100 transition-opacity p-2 bg-[var(--portal-accent)] text-black rounded-full"
              onClick={(e) => e.stopPropagation()}
              data-testid={`download-asset-${variant.id}`}
            >
              <Download size={16} />
            </a>
          </div>
        </div>
      ) : (
        <div className="aspect-video bg-[var(--portal-bg)] flex items-center justify-center">
          <FileText size={32} className="text-[var(--portal-text-muted)]" />
        </div>
      )}

      <div className="p-3 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[var(--portal-accent)]">Variant {variant.variantLabel}</span>
            {variant.adFormat && (
              <span className="text-[9px] px-1.5 py-0.5 bg-[var(--portal-card-deep)] text-[var(--portal-text-muted)] uppercase">{variant.adFormat}</span>
            )}
            {variant.bannerSize && (
              <span className="text-[9px] px-1.5 py-0.5 bg-[var(--portal-card-deep)] text-[var(--portal-text-muted)]">{variant.bannerSize}</span>
            )}
          </div>
          {campaign && (
            <span className="text-[9px] text-[var(--portal-text-muted)] truncate max-w-[120px]">{campaign.name}</span>
          )}
        </div>

        {variant.headline && (
          <p className="text-sm font-medium text-[var(--portal-text)] leading-tight">{variant.headline}</p>
        )}

        <button
          onClick={() => setShowDetails(!showDetails)}
          className="flex items-center gap-1 text-[10px] text-[var(--portal-text-muted)] hover:text-[var(--portal-text)] transition-colors"
          data-testid={`toggle-details-${variant.id}`}
        >
          <ChevronDown size={10} className={`transition-transform ${showDetails ? "rotate-180" : ""}`} />
          {showDetails ? "Skjul detaljer" : "Vis kopitekst & UTM"}
        </button>

        {showDetails && (
          <div className="space-y-2 pt-1 border-t border-[var(--portal-border)]">
            {variant.primaryText && (
              <div>
                <span className="text-[9px] text-[var(--portal-text-muted)] uppercase tracking-wider">Primærtekst</span>
                <p className="text-xs text-[var(--portal-text)] mt-0.5 leading-relaxed">{variant.primaryText}</p>
                <CopyButton text={variant.primaryText} label="primærtekst" />
              </div>
            )}
            {variant.description && (
              <div>
                <span className="text-[9px] text-[var(--portal-text-muted)] uppercase tracking-wider">Beskrivelse</span>
                <p className="text-xs text-[var(--portal-text)] mt-0.5">{variant.description}</p>
                <CopyButton text={variant.description} label="beskrivelse" />
              </div>
            )}
            {variant.headline && (
              <div>
                <span className="text-[9px] text-[var(--portal-text-muted)] uppercase tracking-wider">Overskrift</span>
                <p className="text-xs text-[var(--portal-text)] mt-0.5">{variant.headline}</p>
                <CopyButton text={variant.headline} label="overskrift" />
              </div>
            )}
            {variant.callToAction && (
              <div className="flex items-center gap-2">
                <span className="text-[9px] text-[var(--portal-text-muted)]">CTA:</span>
                <span className="text-xs text-[var(--portal-accent)]">{variant.callToAction}</span>
                <CopyButton text={variant.callToAction} label="cta" />
              </div>
            )}

            <div className="pt-2 border-t border-[var(--portal-border)]">
              <span className="text-[9px] text-[var(--portal-text-muted)] uppercase tracking-wider flex items-center gap-1">
                <Link2 size={9} /> Tracking & UTM
              </span>
              <div className="mt-1 space-y-1">
                {variant.trackingUrl && (
                  <div className="flex items-center gap-1">
                    <p className="text-[10px] text-[var(--portal-text-muted)] truncate flex-1 font-mono">{variant.trackingUrl}</p>
                    <CopyButton text={variant.trackingUrl} label="url" />
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 text-[9px]">
                  {variant.utmSource && <span className="px-1 py-0.5 bg-[var(--portal-card-deep)] text-[var(--portal-text-muted)]">source: {variant.utmSource}</span>}
                  {variant.utmMedium && <span className="px-1 py-0.5 bg-[var(--portal-card-deep)] text-[var(--portal-text-muted)]">medium: {variant.utmMedium}</span>}
                  <span className="px-1 py-0.5 bg-[var(--portal-card-deep)] text-[var(--portal-text-muted)]">content: {variant.utmContent}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          {variant.imageUrl && (
            <a
              href={variant.imageUrl}
              download
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 px-2 py-1.5 text-[10px] bg-[var(--portal-accent)] hover:bg-[var(--portal-accent-hover)] text-black rounded font-medium transition-colors"
              data-testid={`button-download-${variant.id}`}
            >
              <Download size={10} /> Last ned
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function RequestForm({
  campaigns,
  onClose,
}: {
  campaigns: CampaignRef[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id || "");
  const [description, setDescription] = useState("");

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await portalFetch("/api/partner/portal/variant-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, description }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Feil ved innsending");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partner-variant-requests"] });
      onClose();
    },
  });

  return (
    <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4 space-y-3" data-testid="form-variant-request">
      <h3 className="text-sm font-bold text-[var(--portal-text)]">Be om nye varianter</h3>
      <div>
        <label className="block text-[10px] font-medium text-[var(--portal-text-muted)] mb-1">Kampanje</label>
        <select
          value={campaignId}
          onChange={(e) => setCampaignId(e.target.value)}
          className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-xs text-[var(--portal-text)] focus:outline-none focus:border-[var(--portal-accent)]"
          data-testid="select-campaign"
        >
          {campaigns.map(c => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-[10px] font-medium text-[var(--portal-text-muted)] mb-1">Hva trenger du?</label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="F.eks. ny vinkel for sommerkampanje, annet format, ny tekstvariant..."
          className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-xs text-[var(--portal-text)] placeholder:text-[var(--portal-text-muted)] focus:outline-none focus:border-[var(--portal-accent)] min-h-[80px]"
          data-testid="input-request-description"
        />
      </div>
      {createMutation.error && (
        <p className="text-xs text-red-400">{(createMutation.error as Error).message}</p>
      )}
      <div className="flex items-center gap-2">
        <button
          onClick={() => createMutation.mutate()}
          disabled={createMutation.isPending || !campaignId || description.length < 3}
          className="flex items-center gap-1 px-3 py-1.5 text-xs bg-[var(--portal-accent)] hover:bg-[var(--portal-accent-hover)] text-black rounded font-medium disabled:opacity-50 transition-colors"
          data-testid="button-submit-request"
        >
          {createMutation.isPending ? <Loader2 size={12} className="animate-spin" /> : <MessageSquarePlus size={12} />}
          Send forespørsel
        </button>
        <button onClick={onClose} className="text-xs text-[var(--portal-text-muted)] hover:text-[var(--portal-text)] px-3 py-1.5" data-testid="button-cancel-request">
          Avbryt
        </button>
      </div>
    </div>
  );
}

export function Assets({ partner }: { partner: PartnerInfo }) {
  const [campaignFilter, setCampaignFilter] = useState("all");
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [activeTab, setActiveTab] = useState<"assets" | "requests">("assets");

  const { data: creativeData, isLoading: loadingAssets } = useQuery<{
    variants: CreativeVariant[];
    campaigns: CampaignRef[];
  }>({
    queryKey: ["partner-creative-assets"],
    queryFn: async () => {
      const res = await portalFetch("/api/partner/portal/creative-assets");
      if (!res.ok) throw new Error("Feil ved henting av assets");
      return res.json();
    },
  });

  const { data: requests = [], isLoading: loadingRequests } = useQuery<VariantRequest[]>({
    queryKey: ["partner-variant-requests"],
    queryFn: async () => {
      const res = await portalFetch("/api/partner/portal/variant-requests");
      if (!res.ok) throw new Error("Feil ved henting av forespørsler");
      return res.json();
    },
  });

  const variants = creativeData?.variants || [];
  const campaigns = creativeData?.campaigns || [];

  const filteredVariants = campaignFilter === "all"
    ? variants
    : variants.filter(v => v.campaignId === campaignFilter);

  const campaignMap = new Map(campaigns.map(c => [c.id, c]));

  const handleDownloadAll = (campaignId: string) => {
    window.open(`/api/partner/portal/creative-assets/download-all?campaignId=${campaignId}`, "_blank");
  };

  return (
    <div data-testid="section-partner-assets">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-bold text-[var(--portal-text)]" data-testid="text-assets-title">Kreativt materiale</h2>
          <p className="text-xs text-[var(--portal-text-muted)] mt-1">Godkjente assets, kopitekst og UTM-lenker for dine kampanjer</p>
        </div>
        <button
          onClick={() => setShowRequestForm(true)}
          className="flex items-center gap-1.5 px-3 py-2 text-xs bg-[var(--portal-accent)] hover:bg-[var(--portal-accent-hover)] text-black rounded font-medium transition-colors"
          data-testid="button-request-variant"
        >
          <MessageSquarePlus size={14} /> Be om varianter
        </button>
      </div>

      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setActiveTab("assets")}
          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded transition-colors ${
            activeTab === "assets"
              ? "bg-[var(--portal-accent)]/20 text-[var(--portal-accent)] border border-[var(--portal-accent)]/40"
              : "bg-[var(--portal-card-deep)] border border-[var(--portal-border)] text-[var(--portal-text-muted)] hover:border-[var(--portal-border)]"
          }`}
          data-testid="tab-assets"
        >
          <Image size={14} /> Assets ({variants.length})
        </button>
        <button
          onClick={() => setActiveTab("requests")}
          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded transition-colors ${
            activeTab === "requests"
              ? "bg-[var(--portal-accent)]/20 text-[var(--portal-accent)] border border-[var(--portal-accent)]/40"
              : "bg-[var(--portal-card-deep)] border border-[var(--portal-border)] text-[var(--portal-text-muted)] hover:border-[var(--portal-border)]"
          }`}
          data-testid="tab-requests"
        >
          <MessageSquarePlus size={14} /> Forespørsler ({requests.length})
        </button>
      </div>

      {showRequestForm && campaigns.length > 0 && (
        <div className="mb-4">
          <RequestForm campaigns={campaigns} onClose={() => setShowRequestForm(false)} />
        </div>
      )}

      {activeTab === "assets" && (
        <>
          {campaigns.length > 1 && (
            <div className="flex gap-2 mb-4 overflow-x-auto">
              <button
                onClick={() => setCampaignFilter("all")}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  campaignFilter === "all"
                    ? "bg-[var(--portal-accent)]/20 text-[var(--portal-accent)] border border-[var(--portal-accent)]/40"
                    : "bg-[var(--portal-card-deep)] border border-[var(--portal-border)] text-[var(--portal-text-muted)] hover:border-[var(--portal-border)]"
                }`}
                data-testid="filter-all"
              >
                Alle kampanjer ({variants.length})
              </button>
              {campaigns.map(c => {
                const cnt = variants.filter(v => v.campaignId === c.id).length;
                return (
                  <button
                    key={c.id}
                    onClick={() => setCampaignFilter(c.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                      campaignFilter === c.id
                        ? "bg-[var(--portal-accent)]/20 text-[var(--portal-accent)] border border-[var(--portal-accent)]/40"
                        : "bg-[var(--portal-card-deep)] border border-[var(--portal-border)] text-[var(--portal-text-muted)] hover:border-[var(--portal-border)]"
                    }`}
                    data-testid={`filter-campaign-${c.id}`}
                  >
                    {c.name} ({cnt})
                  </button>
                );
              })}
            </div>
          )}

          {campaignFilter !== "all" && filteredVariants.length > 0 && (
            <div className="mb-4">
              <button
                onClick={() => handleDownloadAll(campaignFilter)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs bg-[var(--portal-card-deep)] hover:bg-[var(--portal-border)] text-[var(--portal-text)] rounded font-medium transition-colors"
                data-testid="button-download-all"
              >
                <Package size={14} /> Last ned alle ({filteredVariants.length} assets som zip)
              </button>
            </div>
          )}

          {loadingAssets ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 size={24} className="animate-spin text-[var(--portal-text-muted)]" />
            </div>
          ) : filteredVariants.length === 0 ? (
            <div className="bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded-lg p-12 text-center">
              <Image size={40} className="mx-auto text-[var(--portal-text-muted)] mb-3" />
              <p className="text-sm text-[var(--portal-text-muted)]">Ingen godkjente assets tilgjengelig.</p>
              <p className="text-xs text-[var(--portal-text-muted)] mt-1">Admin vil gjøre assets synlige for deg etter godkjenning.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredVariants.map(variant => (
                <AssetCard
                  key={variant.id}
                  variant={variant}
                  campaign={campaignMap.get(variant.campaignId)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {activeTab === "requests" && (
        <div className="space-y-3">
          {loadingRequests ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 size={24} className="animate-spin text-[var(--portal-text-muted)]" />
            </div>
          ) : requests.length === 0 ? (
            <div className="bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded-lg p-12 text-center">
              <MessageSquarePlus size={40} className="mx-auto text-[var(--portal-text-muted)] mb-3" />
              <p className="text-sm text-[var(--portal-text-muted)]">Ingen forespørsler ennå.</p>
              <p className="text-xs text-[var(--portal-text-muted)] mt-1">Bruk "Be om varianter"-knappen for å sende en forespørsel.</p>
            </div>
          ) : (
            requests.map(req => {
              const statusCfg = STATUS_CONFIG[req.status] || STATUS_CONFIG.requested;
              const StatusIcon = statusCfg.icon;
              return (
                <div key={req.id} className="bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded-lg p-4" data-testid={`variant-request-${req.id}`}>
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <StatusIcon size={14} className={statusCfg.color} />
                        <span className={`text-xs font-medium ${statusCfg.color}`}>{statusCfg.label}</span>
                        <span className="text-[9px] text-[var(--portal-text-muted)]">{req.campaignName}</span>
                      </div>
                      <p className="text-sm text-[var(--portal-text)]">{req.description}</p>
                      {req.adminNotes && (
                        <div className="mt-2 bg-[var(--portal-card-deep)]/60 rounded px-3 py-2">
                          <span className="text-[9px] text-[var(--portal-text-muted)] uppercase">Admin-kommentar:</span>
                          <p className="text-xs text-[var(--portal-text)] mt-0.5">{req.adminNotes}</p>
                        </div>
                      )}
                    </div>
                    <span className="text-[9px] text-[var(--portal-text-muted)] ml-3 whitespace-nowrap">
                      {new Date(req.createdAt).toLocaleDateString("nb-NO")}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
