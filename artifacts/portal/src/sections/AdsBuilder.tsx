import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient } from "../lib/queryClient";
import {
  ChevronRight, Check, Image, Type, Globe, Wand2, Copy, ExternalLink
} from "lucide-react";
import type { PartnerInfo } from "../PartnerPortal";

interface Campaign {
  id: string;
  name: string;
  status: string;
  accessLevel: string;
}

interface AdSetInfo {
  id: string;
  name: string;
  format: string;
  campaignId: string;
  bannerSizes: string[] | null;
  placementTypes: string[] | null;
}

interface LandingPage {
  id: string;
  url: string;
  label: string | null;
}

interface CampaignDetailResponse {
  campaign: Campaign;
  adSets: AdSetInfo[];
  landingPages: LandingPage[];
  accessLevel: string;
}

interface CreatedVariant {
  id: string;
  variantLabel: string;
  trackingUrl: string;
  utmContent: string;
}

type Step = "campaign" | "adset" | "create" | "done";

export function AdsBuilder({ partner }: { partner: PartnerInfo }) {
  const [step, setStep] = useState<Step>("campaign");
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);
  const [selectedAdSet, setSelectedAdSet] = useState<AdSetInfo | null>(null);
  const [headline, setHeadline] = useState("");
  const [primaryText, setPrimaryText] = useState("");
  const [description, setDescription] = useState("");
  const [callToAction, setCta] = useState("SHOP_NOW");
  const [imageUrl, setImageUrl] = useState("");
  const [landingPageId, setLandingPageId] = useState("");
  const [selectedBannerSize, setSelectedBannerSize] = useState("");
  const [selectedPlacementType, setSelectedPlacementType] = useState("");
  const [createdVariant, setCreatedVariant] = useState<CreatedVariant | null>(null);

  const writeCampaignIds = (partner.campaignAccess || [])
    .filter(a => a.accessLevel === "write")
    .map(a => a.campaignId);

  const { data: campaigns } = useQuery<Campaign[]>({
    queryKey: ["partner-portal-campaigns"],
    queryFn: async () => {
      const res = await fetch("/api/partner/portal/campaigns", { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  const writeCampaigns = (campaigns || []).filter(c => writeCampaignIds.includes(c.id));

  const { data: campaignDetail } = useQuery<CampaignDetailResponse>({
    queryKey: ["partner-campaign-detail", selectedCampaign?.id],
    queryFn: async () => {
      const res = await fetch(`/api/partner/portal/campaigns/${selectedCampaign!.id}`, { credentials: "include" });
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
    enabled: !!selectedCampaign,
  });

  const landingPages = campaignDetail?.landingPages || [];

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/partner/portal/variants", {
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId: selectedCampaign!.id,
          adSetId: selectedAdSet!.id,
          headline: headline || undefined,
          primaryText: primaryText || undefined,
          description: description || undefined,
          callToAction,
          imageUrl: imageUrl || undefined,
          landingPageId: landingPageId || undefined,
          adFormat: selectedAdSet!.format,
          bannerSize: selectedBannerSize || undefined,
          placementType: selectedPlacementType || undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Kunne ikke opprette variant");
      }
      return res.json() as Promise<CreatedVariant>;
    },
    onSuccess: (data) => {
      setCreatedVariant(data);
      setStep("done");
      queryClient.invalidateQueries({ queryKey: ["partner-portal-campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["partner-adset-detail"] });
      queryClient.invalidateQueries({ queryKey: ["partner-all-variants"] });
    },
  });

  const resetForm = () => {
    setStep("campaign");
    setSelectedCampaign(null);
    setSelectedAdSet(null);
    setHeadline("");
    setPrimaryText("");
    setDescription("");
    setCta("SHOP_NOW");
    setImageUrl("");
    setLandingPageId("");
    setSelectedBannerSize("");
    setSelectedPlacementType("");
    setCreatedVariant(null);
  };

  const steps = [
    { id: "campaign", label: "Velg kampanje" },
    { id: "adset", label: "Velg adset" },
    { id: "create", label: "Opprett annonse" },
    { id: "done", label: "Ferdig" },
  ];
  const currentIdx = steps.findIndex(s => s.id === step);

  const format = selectedAdSet?.format || "native";

  return (
    <div className="max-w-3xl" data-testid="section-ads-builder">
      <div className="mb-6">
        <h2 className="text-lg font-bold text-[var(--portal-text)]">Ads Builder</h2>
        <p className="text-xs text-[var(--portal-text-muted)] mt-0.5">Opprett nye annonse-varianter</p>
      </div>

      <div className="flex items-center gap-2 mb-6">
        {steps.map((s, i) => (
          <div key={s.id} className="flex items-center gap-2">
            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
              i < currentIdx ? "bg-emerald-500 text-[var(--portal-text)]" :
              i === currentIdx ? "bg-[var(--portal-accent)] text-black" :
              "bg-stone-700 text-[var(--portal-text-muted)]"
            }`}>
              {i < currentIdx ? <Check size={14} /> : i + 1}
            </div>
            <span className={`text-xs hidden sm:inline ${i === currentIdx ? "text-[var(--portal-text)] font-medium" : "text-[var(--portal-text-muted)]"}`}>{s.label}</span>
            {i < steps.length - 1 && <ChevronRight size={14} className="text-[var(--portal-text-muted)]" />}
          </div>
        ))}
      </div>

      {step === "campaign" && (
        <div className="space-y-3" data-testid="step-select-campaign">
          <h3 className="text-sm font-bold text-[var(--portal-text)] mb-2">Velg kampanje med skrivetilgang</h3>
          {writeCampaigns.length === 0 ? (
            <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-6 text-center">
              <p className="text-[var(--portal-text-muted)] text-sm">Du har ingen kampanjer med skrivetilgang</p>
            </div>
          ) : writeCampaigns.map(c => (
            <button
              key={c.id}
              onClick={() => { setSelectedCampaign(c); setStep("adset"); }}
              className="w-full bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4 text-left hover:border-[var(--portal-accent)]/30 transition-colors group"
              data-testid={`select-campaign-${c.id}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[var(--portal-text)]">{c.name}</span>
                <ChevronRight size={16} className="text-[var(--portal-text-muted)] group-hover:text-[var(--portal-accent)]" />
              </div>
            </button>
          ))}
        </div>
      )}

      {step === "adset" && (
        <div className="space-y-3" data-testid="step-select-adset">
          <h3 className="text-sm font-bold text-[var(--portal-text)] mb-2">Velg adset i {selectedCampaign?.name}</h3>
          {(campaignDetail?.adSets || []).length === 0 ? (
            <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-6 text-center">
              <p className="text-[var(--portal-text-muted)] text-sm">Ingen adsets i denne kampanjen</p>
            </div>
          ) : (campaignDetail?.adSets || []).map(s => (
            <button
              key={s.id}
              onClick={() => { setSelectedAdSet(s); setStep("create"); }}
              className="w-full bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4 text-left hover:border-[var(--portal-accent)]/30 transition-colors group"
              data-testid={`select-adset-${s.id}`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-[var(--portal-text)]">{s.name}</span>
                  <span className="px-1.5 py-0.5 bg-stone-700/30 rounded text-[10px] text-[var(--portal-text-muted)] uppercase">{s.format}</span>
                </div>
                <ChevronRight size={16} className="text-[var(--portal-text-muted)] group-hover:text-[var(--portal-accent)]" />
              </div>
              {s.bannerSizes && s.bannerSizes.length > 0 && (
                <p className="text-[10px] text-[var(--portal-text-muted)] mt-1">Storrelser: {s.bannerSizes.join(", ")}</p>
              )}
              {s.placementTypes && s.placementTypes.length > 0 && (
                <p className="text-[10px] text-[var(--portal-text-muted)] mt-1">Plasseringer: {s.placementTypes.join(", ")}</p>
              )}
            </button>
          ))}
          <button onClick={() => setStep("campaign")} className="text-xs text-[var(--portal-text-muted)] hover:text-[var(--portal-accent)] transition-colors" data-testid="button-back-step">
            Tilbake
          </button>
        </div>
      )}

      {step === "create" && (
        <div className="space-y-4" data-testid="step-create-variant">
          <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2 text-xs text-[var(--portal-text-muted)] mb-2">
              <span>{selectedCampaign?.name}</span>
              <ChevronRight size={12} />
              <span>{selectedAdSet?.name}</span>
              <span className="px-1.5 py-0.5 bg-stone-700/30 rounded text-[10px] uppercase">{format}</span>
            </div>

            {format === "native" && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5 flex items-center gap-1">
                    <Type size={12} /> Overskrift
                  </label>
                  <input
                    value={headline}
                    onChange={e => setHeadline(e.target.value)}
                    className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)]"
                    placeholder="Skriv overskrift..."
                    data-testid="input-headline"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5">Primaertekst</label>
                  <textarea
                    value={primaryText}
                    onChange={e => setPrimaryText(e.target.value)}
                    className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)] min-h-[80px]"
                    placeholder="Skriv primaertekst..."
                    data-testid="input-primary-text"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5">Beskrivelse</label>
                  <input
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)]"
                    placeholder="Kort beskrivelse..."
                    data-testid="input-description"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5 flex items-center gap-1">
                    <Image size={12} /> Bilde-URL
                  </label>
                  <input
                    value={imageUrl}
                    onChange={e => setImageUrl(e.target.value)}
                    className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)]"
                    placeholder="https://..."
                    data-testid="input-image-url"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5 flex items-center gap-1">
                    <Globe size={12} /> CTA
                  </label>
                  <select
                    value={callToAction}
                    onChange={e => setCta(e.target.value)}
                    className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)]"
                    data-testid="select-cta"
                  >
                    <option value="SHOP_NOW">Kjop na</option>
                    <option value="LEARN_MORE">Les mer</option>
                    <option value="SIGN_UP">Registrer deg</option>
                    <option value="GET_OFFER">Fa tilbud</option>
                  </select>
                </div>
              </>
            )}

            {format === "display" && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5 flex items-center gap-1">
                    <Image size={12} /> Banner-bilde URL
                  </label>
                  <input
                    value={imageUrl}
                    onChange={e => setImageUrl(e.target.value)}
                    className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)]"
                    placeholder="https://..."
                    data-testid="input-banner-url"
                  />
                </div>
                {selectedAdSet?.bannerSizes && selectedAdSet.bannerSizes.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5">Bannerstorrelse</label>
                    <select
                      value={selectedBannerSize}
                      onChange={e => setSelectedBannerSize(e.target.value)}
                      className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)]"
                      data-testid="select-banner-size"
                    >
                      <option value="">Velg storrelse...</option>
                      {selectedAdSet.bannerSizes.map(size => (
                        <option key={size} value={size}>{size}</option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}

            {format === "content" && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5">Beskrivelse av innholdsplassering</label>
                  <textarea
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)] min-h-[80px]"
                    placeholder="Beskrivelse av innholdsplassering..."
                    data-testid="input-content-description"
                  />
                </div>
                {selectedAdSet?.placementTypes && selectedAdSet.placementTypes.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5">Plasseringstype</label>
                    <select
                      value={selectedPlacementType}
                      onChange={e => setSelectedPlacementType(e.target.value)}
                      className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)]"
                      data-testid="select-placement-type"
                    >
                      <option value="">Velg plassering...</option>
                      {selectedAdSet.placementTypes.map(pt => (
                        <option key={pt} value={pt}>{pt}</option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-[var(--portal-text-muted)] mb-1.5 flex items-center gap-1">
                <Globe size={12} /> Landingsside
              </label>
              <select
                value={landingPageId}
                onChange={e => setLandingPageId(e.target.value)}
                className="w-full bg-[var(--portal-card-deep)] border border-[var(--portal-border)] rounded px-3 py-2 text-[var(--portal-text)] text-sm focus:outline-none focus:border-[var(--portal-accent)]"
                data-testid="select-landing-page"
              >
                <option value="">Standard landingsside</option>
                {landingPages.map(lp => (
                  <option key={lp.id} value={lp.id}>{lp.label || lp.url}</option>
                ))}
              </select>
            </div>

            {(headline || primaryText || imageUrl) && (
              <div className="border border-[var(--portal-border)] rounded-lg p-4 bg-[var(--portal-card-deep)]">
                <p className="text-[10px] text-[var(--portal-text-muted)] mb-2 flex items-center gap-1"><Wand2 size={10} /> Forhandsvisning</p>
                {imageUrl && <img src={imageUrl} alt="Preview" className="w-full h-32 object-cover rounded mb-2" />}
                {headline && <p className="text-sm font-bold text-[var(--portal-text)]">{headline}</p>}
                {primaryText && <p className="text-xs text-[var(--portal-text)] mt-1">{primaryText}</p>}
                {description && <p className="text-[11px] text-[var(--portal-text-muted)] mt-1">{description}</p>}
              </div>
            )}
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => setStep("adset")}
              className="px-4 py-2 text-xs text-[var(--portal-text-muted)] hover:text-[var(--portal-text)] transition-colors"
              data-testid="button-back-create"
            >
              Tilbake
            </button>
            <button
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending}
              className="flex-1 bg-[var(--portal-accent)] hover:bg-[var(--portal-accent-hover)] text-black font-medium py-2.5 rounded text-sm transition-colors disabled:opacity-50"
              data-testid="button-create-variant"
            >
              {createMutation.isPending ? "Oppretter..." : "Opprett variant"}
            </button>
          </div>

          {createMutation.isError && (
            <p className="text-red-400 text-xs">{(createMutation.error as Error).message}</p>
          )}
        </div>
      )}

      {step === "done" && createdVariant && (
        <div className="space-y-4" data-testid="step-done">
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-5 text-center">
            <Check size={32} className="mx-auto text-emerald-400 mb-2" />
            <h3 className="text-sm font-bold text-[var(--portal-text)] mb-1">Variant opprettet!</h3>
            <p className="text-xs text-[var(--portal-text-muted)]">Variant {createdVariant.variantLabel} er klar</p>
          </div>

          {createdVariant.trackingUrl && (
            <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4">
              <p className="text-xs text-[var(--portal-text-muted)] mb-2 flex items-center gap-1"><ExternalLink size={12} /> Sporings-URL</p>
              <div className="bg-[var(--portal-card-deep)] rounded p-3 flex items-start gap-2">
                <p className="text-xs text-[var(--portal-text)] font-mono break-all flex-1">{createdVariant.trackingUrl}</p>
                <button
                  onClick={() => navigator.clipboard.writeText(createdVariant.trackingUrl)}
                  className="text-[var(--portal-text-muted)] hover:text-[var(--portal-accent)] transition-colors shrink-0"
                  data-testid="button-copy-tracking-url"
                >
                  <Copy size={14} />
                </button>
              </div>
            </div>
          )}

          {createdVariant.trackingUrl && (
            <div className="bg-[var(--portal-card)] border border-[var(--portal-border)] rounded-lg p-4">
              <p className="text-xs text-[var(--portal-text-muted)] mb-2">Piksel HTML</p>
              <div className="bg-[var(--portal-card-deep)] rounded p-3 flex items-start gap-2">
                <code className="text-xs text-[var(--portal-text)] font-mono break-all flex-1">
                  {`<img src="${createdVariant.trackingUrl}&event=impression" width="1" height="1" style="display:none" />`}
                </code>
                <button
                  onClick={() => navigator.clipboard.writeText(`<img src="${createdVariant.trackingUrl}&event=impression" width="1" height="1" style="display:none" />`)}
                  className="text-[var(--portal-text-muted)] hover:text-[var(--portal-accent)] transition-colors shrink-0"
                  data-testid="button-copy-pixel"
                >
                  <Copy size={14} />
                </button>
              </div>
            </div>
          )}

          <button
            onClick={resetForm}
            className="w-full bg-[var(--portal-accent)] hover:bg-[var(--portal-accent-hover)] text-black font-medium py-2.5 rounded text-sm transition-colors"
            data-testid="button-create-new"
          >
            Opprett ny variant
          </button>
        </div>
      )}
    </div>
  );
}
