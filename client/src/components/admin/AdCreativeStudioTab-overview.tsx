import { useState, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import {
  Check, Eye, Loader2, Plus,
  BarChart3, MousePointerClick, ShoppingCart, TrendingUp, Target,
  DollarSign, ChevronDown, ArrowRight, Percent,
  X, Calendar
} from "lucide-react";
import type {
  FullCampaign, VariantData, FunnelStat, ParsedVariant,
} from "./AdCreativeStudioTab-types";
import {
  PLATFORM_BADGE, STATUS_DOT, OVERVIEW_PLATFORMS,
} from "./AdCreativeStudioTab-types";
import {
  parseVariantsFromUrlFormat, VGNativePreview, AddVariantInline, NewCampaignPanel, ImageUploader,
} from "./AdCreativeStudioTab-helpers";
import { CampaignExpandedContent } from "./AdCreativeStudioTab-cards";

export function StudioOverview() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [updatingVariant, setUpdatingVariant] = useState<string | null>(null);
  const [showNewCampaign, setShowNewCampaign] = useState(false);
  const [addingVariantCampaignId, setAddingVariantCampaignId] = useState<string | null>(null);
  const [previewVariantId, setPreviewVariantId] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [newCampaignName, setNewCampaignName] = useState("");
  const [newCampaignPlatform, setNewCampaignPlatform] = useState("vg");
  const [pasteText, setPasteText] = useState("");
  const [parsedVariants, setParsedVariants] = useState<ParsedVariant[]>([]);
  const [utmSource, setUtmSource] = useState("");
  const [utmMedium, setUtmMedium] = useState("");
  const [utmCampaign, setUtmCampaign] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState("");
  const [syncStatus, setSyncStatus] = useState<"idle" | "syncing" | "done" | "error">("idle");
  const [syncMessage, setSyncMessage] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const { data: fullCampaigns = [] } = useQuery<FullCampaign[]>({
    queryKey: ["/api/admin/ads/campaigns"],
  });

  const { data: allVariants = [] } = useQuery<VariantData[]>({
    queryKey: ["/api/admin/ads/variants"],
    queryFn: () => apiRequest("/api/admin/ads/variants"),
  });

  const { data: funnelStats = [] } = useQuery<FunnelStat[]>({
    queryKey: ["/api/admin/ads/funnel-stats", dateFrom, dateTo],
    queryFn: () => {
      const params = new URLSearchParams();
      if (dateFrom) params.set("from", dateFrom);
      if (dateTo) params.set("to", dateTo);
      const qs = params.toString();
      return apiRequest(`/api/admin/ads/funnel-stats${qs ? `?${qs}` : ""}`);
    },
  });

  const updateVariantStatus = async (variantId: string, status: string) => {
    setUpdatingVariant(variantId);
    try {
      await apiRequest(`/api/admin/ads/variants/${variantId}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
        headers: { "Content-Type": "application/json" },
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants"] });
    } finally {
      setUpdatingVariant(null);
    }
  };

  const runSync = useCallback(async (silent = false) => {
    if (!silent) setSyncStatus("syncing");
    try {
      const result = await apiRequest<{ synced?: number }>("/api/admin/ads/sync-performance", { method: "POST" });
      setLastSyncedAt(new Date());
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants"] });
      if (!silent) {
        setSyncMessage(`Ferdig – ${result.synced ?? 0} kampanjer oppdatert`);
        setSyncStatus("done");
        setTimeout(() => setSyncStatus("idle"), 4000);
      }
    } catch {
      if (!silent) {
        setSyncMessage("Synk feilet");
        setSyncStatus("error");
        setTimeout(() => setSyncStatus("idle"), 4000);
      }
    }
  }, [queryClient]);

  const didAutoSync = useRef(false);
  useEffect(() => {
    if (!didAutoSync.current) {
      didAutoSync.current = true;
      runSync(true);
    }
  }, []);

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handlePasteChange = (text: string) => {
    setPasteText(text);
    if (text.trim()) {
      const variants = parseVariantsFromUrlFormat(text);
      setParsedVariants(variants);
      if (variants.length > 0) {
        const first = variants[0];
        if (first.utmSource) setUtmSource(first.utmSource);
        if (first.utmMedium) setUtmMedium(first.utmMedium);
        if (first.utmCampaign) setUtmCampaign(first.utmCampaign);
      }
    } else {
      setParsedVariants([]);
    }
  };

  const handleSaveCampaign = async () => {
    if (!newCampaignName.trim()) {
      setSaveError("Kampanjenavn er påkrevd.");
      return;
    }
    setSaveStatus("saving");
    setSaveError("");
    try {
      const campaign = await apiRequest<{ id: string; [key: string]: unknown }>("/api/admin/ads/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: newCampaignName.trim(),
          platform: newCampaignPlatform,
          objective: "conversions",
          status: "draft",
          utmSource: utmSource || undefined,
          utmMedium: utmMedium || undefined,
        }),
        headers: { "Content-Type": "application/json" },
      });

      for (const v of parsedVariants) {
        await apiRequest("/api/admin/ads/variants", {
          method: "POST",
          body: JSON.stringify({
            campaignId: campaign.id,
            variantLabel: v.label,
            headline: v.headline,
            imageUrl: v.imageUrl.trim() || undefined,
            utmId: v.utmId,
            utmContent: v.utmContent || undefined,
            utmSource: utmSource || v.utmSource || undefined,
            utmMedium: utmMedium || v.utmMedium || undefined,
            utmCampaign: utmCampaign || v.utmCampaign || undefined,
            landingPageUrl: v.landingPageUrl,
            status: "draft",
          }),
          headers: { "Content-Type": "application/json" },
        });
      }

      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/ads/variants"] });

      setShowNewCampaign(false);
      setNewCampaignName("");
      setNewCampaignPlatform("vg");
      setPasteText("");
      setParsedVariants([]);
      setUtmSource("");
      setUtmMedium("");
      setUtmCampaign("");
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 3000);
    } catch (e) {
      setSaveStatus("error");
      setSaveError(e instanceof Error ? e.message : "Lagring feilet. Prøv igjen.");
    }
  };

  const totalClicks = fullCampaigns.reduce((s, c) => s + (allVariants.filter(v => v.campaignId === c.id).reduce((a, v) => a + (v.clicks || 0), 0)), 0);
  const totalCheckoutStarts = funnelStats.reduce((s, f) => s + f.checkoutStart, 0);
  const totalPurchases = fullCampaigns.reduce((s, c) => s + (c.totalConversions || 0), 0);
  const totalRevenue = fullCampaigns.reduce((s, c) => s + (c.totalRevenue || 0), 0);
  const totalSpend = fullCampaigns.reduce((s, c) => s + (c.totalSpend || 0), 0);
  const globalCPA = totalPurchases > 0 ? Math.round(totalSpend / totalPurchases) : 0;

  return (
    <div data-testid="studio-overview">
      <div className="flex items-start justify-between mb-4 gap-3 flex-wrap">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Calendar size={12} className="text-stone-400 shrink-0" />
            <input
              type="date"
              value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
              className="text-[10px] border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300 bg-white"
              data-testid="input-date-from"
            />
            <span className="text-[10px] text-stone-400">–</span>
            <input
              type="date"
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              className="text-[10px] border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300 bg-white"
              data-testid="input-date-to"
            />
            {(dateFrom || dateTo) && (
              <button
                onClick={() => { setDateFrom(""); setDateTo(""); }}
                className="flex items-center gap-1 text-[10px] text-stone-400 hover:text-stone-700 border border-stone-200 px-2 py-1 transition-colors"
                data-testid="button-clear-dates"
                title="Fjern datofilter"
              >
                <X size={9} /> Alle datoer
              </button>
            )}
            {(dateFrom || dateTo) && (
              <span className="text-[9px] text-[#D4AF37] font-medium tracking-wide">FILTRERT</span>
            )}
          </div>
          <div className="flex items-center gap-1 flex-wrap pl-5">
            {(() => {
              const fmt = (d: Date) => d.toISOString().slice(0, 10);
              const today = new Date();
              const d = (n: number) => { const x = new Date(today); x.setDate(today.getDate() - n); return x; };
              const presets = [
                { label: "I dag", from: fmt(today), to: fmt(today) },
                { label: "I går", from: fmt(d(1)), to: fmt(d(1)) },
                { label: "Denne uken", from: fmt((() => { const x = new Date(today); x.setDate(today.getDate() - ((today.getDay() + 6) % 7)); return x; })()), to: fmt(today) },
                { label: "Denne mnd.", from: fmt(new Date(today.getFullYear(), today.getMonth(), 1)), to: fmt(today) },
                { label: "7 dager", from: fmt(d(6)), to: fmt(today) },
                { label: "14 dager", from: fmt(d(13)), to: fmt(today) },
                { label: "30 dager", from: fmt(d(29)), to: fmt(today) },
              ];
              return presets.map(p => {
                const active = dateFrom === p.from && dateTo === p.to;
                return (
                  <button
                    key={p.label}
                    onClick={() => { setDateFrom(p.from); setDateTo(p.to); }}
                    className={`text-[9px] px-2 py-0.5 border transition-colors ${active ? "bg-stone-800 text-white border-stone-800" : "border-stone-200 text-stone-500 hover:border-stone-400 hover:text-stone-700 bg-white"}`}
                    data-testid={`button-preset-${p.label}`}
                  >
                    {p.label}
                  </button>
                );
              });
            })()}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => runSync(false)}
            disabled={syncStatus === "syncing"}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-stone-100 text-stone-700 hover:bg-stone-200 disabled:opacity-50 transition-colors border border-stone-200"
            data-testid="button-sync-performance"
          >
            {syncStatus === "syncing" ? (
              <><Loader2 size={12} className="animate-spin" /> Synkroniserer…</>
            ) : syncStatus === "done" ? (
              <><Check size={12} className="text-[#D4AF37]" /> {syncMessage}</>
            ) : syncStatus === "error" ? (
              <><X size={12} className="text-stone-500" /> {syncMessage}</>
            ) : (
              <><TrendingUp size={12} /> Synk salgsdata</>
            )}
          </button>
          <button
            onClick={() => setShowNewCampaign(v => !v)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#D4AF37] text-[#1C1C1C] hover:bg-[#C4A030] transition-colors"
            data-testid="button-new-campaign-overview"
          >
            <Plus size={13} /> Ny kampanje
          </button>
        </div>
      </div>

      {showNewCampaign && (
        <div className="border border-stone-200 bg-white p-5 mb-5" data-testid="new-campaign-panel">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-stone-800">{t("adCreative.overview.newCampaign", "Ny kampanje")}</h3>
            <button onClick={() => setShowNewCampaign(false)} className="text-stone-400 hover:text-stone-600 transition-colors" data-testid="button-close-new-campaign">
              <X size={14} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Kampanjenavn</label>
              <input
                type="text"
                value={newCampaignName}
                onChange={e => setNewCampaignName(e.target.value)}
                placeholder="f.eks. April – Sommer 2025"
                className="w-full text-sm border border-stone-200 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-stone-300"
                data-testid="input-new-campaign-name"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Plattform</label>
              <div className="flex flex-wrap gap-1.5">
                {OVERVIEW_PLATFORMS.map(p => (
                  <button
                    key={p.value}
                    onClick={() => setNewCampaignPlatform(p.value)}
                    className={`px-3 py-1.5 text-xs font-medium border transition-colors ${newCampaignPlatform === p.value ? "bg-[#D4AF37] text-[#1C1C1C] border-[#D4AF37]" : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"}`}
                    data-testid={`button-platform-${p.value}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mb-4">
            <label className="block text-[11px] font-medium text-stone-600 uppercase tracking-wide mb-1">Lim inn varianter</label>
            <p className="text-[10px] text-stone-400 mb-2">{"Format: overskrift på linje 1, URL på linje 2, tom linje mellom varianter. UTM-parametere trekkes ut automatisk."}</p>
            <textarea
              value={pasteText}
              onChange={e => handlePasteChange(e.target.value)}
              rows={6}
              placeholder={ "Start nå: Rask sommerfarge, sterkere hår og negler\\nhttps://betakaroten.plus/?utm_source=vg&utm_medium=native&utm_campaign=april&utm_id=split&utm_content=start\\n\\nRaskt dyp farge med 20mg betakaroten + vitaminer\\nhttps://betakaroten.plus/?utm_source=vg&utm_medium=native&utm_campaign=april&utm_id=lab&utm_content=20mg"}
              className="w-full text-xs font-mono border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-stone-300"
              data-testid="textarea-paste-variants"
            />
          </div>

          {parsedVariants.length > 0 && (
            <div className="mb-4">
              <p className="text-[10px] font-medium text-stone-600 mb-2">{parsedVariants.length} variant{parsedVariants.length !== 1 ? "er" : ""} gjenkjent:</p>
              <div className="space-y-2">
                {parsedVariants.map((v, vi) => (
                  <div key={v.label} className="bg-stone-50 border border-stone-100 px-3 py-2" data-testid={`parsed-variant-${v.label}`}>
                    <div className="flex items-start gap-2 mb-1.5">
                      <span className="font-semibold text-[10px] text-stone-800 shrink-0 mt-0.5">Var. {v.label}</span>
                      <span className="text-[10px] text-stone-600 flex-1 leading-snug">{v.headline}</span>
                      <div className="flex gap-1.5 shrink-0">
                        {v.utmId && <span className="font-mono text-[9px] text-stone-400 bg-stone-100 px-1 py-0.5">id:{v.utmId}</span>}
                        {v.utmContent && <span className="font-mono text-[9px] text-stone-400 bg-stone-100 px-1 py-0.5">ct:{v.utmContent}</span>}
                      </div>
                    </div>
                    <ImageUploader
                      value={v.imageUrl}
                      onChange={url => setParsedVariants(prev => prev.map((p, i) => i === vi ? { ...p, imageUrl: url } : p))}
                      compact
                      schibstedValidation
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-3 mt-3">
                <div>
                  <label className="block text-[10px] text-stone-500 mb-1">utm_source</label>
                  <input
                    type="text"
                    value={utmSource}
                    onChange={e => setUtmSource(e.target.value)}
                    className="w-full text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300"
                    data-testid="input-utm-source"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-stone-500 mb-1">utm_medium</label>
                  <input
                    type="text"
                    value={utmMedium}
                    onChange={e => setUtmMedium(e.target.value)}
                    className="w-full text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300"
                    data-testid="input-utm-medium"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-stone-500 mb-1">utm_campaign</label>
                  <input
                    type="text"
                    value={utmCampaign}
                    onChange={e => setUtmCampaign(e.target.value)}
                    className="w-full text-xs border border-stone-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-stone-300"
                    data-testid="input-utm-campaign"
                  />
                </div>
              </div>
            </div>
          )}

          {saveError && <p className="text-xs text-stone-500 mb-3">{saveError}</p>}

          <div className="flex items-center gap-3">
            <button
              onClick={handleSaveCampaign}
              disabled={saveStatus === "saving" || !newCampaignName.trim()}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-stone-800 text-white hover:bg-stone-700 disabled:opacity-50 transition-colors"
              data-testid="button-save-campaign"
            >
              {saveStatus === "saving" ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
              {saveStatus === "saving" ? "Lagrer…" : `Lagre kampanje${parsedVariants.length > 0 ? ` (${parsedVariants.length} varianter)` : ""}`}
            </button>
            <button
              onClick={() => setShowNewCampaign(false)}
              className="text-xs text-stone-400 hover:text-stone-600 transition-colors"
              data-testid="button-cancel-new-campaign"
            >
              {"Avbryt"}
            </button>
          </div>
        </div>
      )}

      {saveStatus === "saved" && (
        <div className="flex items-center gap-2 px-3 py-2 bg-stone-50 border border-stone-200 text-stone-700 text-xs mb-4" data-testid="save-success-banner">
          <Check size={12} /> Kampanje lagret!
        </div>
      )}

      <div className="grid grid-cols-3 md:grid-cols-6 gap-px bg-stone-200 border border-stone-200 mb-6">
        {[
          { label: "Kampanjer", value: String(fullCampaigns.length), icon: <BarChart3 size={13} /> },
          { label: "Klikk", value: totalClicks.toLocaleString("nb-NO"), icon: <MousePointerClick size={13} /> },
          { label: "Legg i kurv", value: totalCheckoutStarts.toLocaleString("nb-NO"), icon: <ShoppingCart size={13} /> },
          { label: "Kjøp", value: String(totalPurchases), icon: <Target size={13} /> },
          { label: "Omsetning", value: totalRevenue > 0 ? `${totalRevenue.toLocaleString("nb-NO")} kr` : "–", icon: <TrendingUp size={13} /> },
          { label: "CPA", value: globalCPA > 0 ? `${globalCPA} kr` : "–", icon: <DollarSign size={13} /> },
        ].map(kpi => (
          <div key={kpi.label} className="bg-white p-3" data-testid={`kpi-overview-${kpi.label}`}>
            <div className="flex items-center gap-1.5 text-stone-400 mb-1">{kpi.icon}<span className="text-[10px]">{kpi.label}</span></div>
            <p className="text-base font-bold text-stone-900">{kpi.value}</p>
          </div>
        ))}
      </div>

      {lastSyncedAt && (
        <p className="text-[10px] text-stone-400 mb-4 -mt-3" data-testid="text-last-synced">
          Siste synkronisert: kl. {lastSyncedAt.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })}
        </p>
      )}

      {fullCampaigns.length === 0 ? (
        <div className="border border-stone-200 bg-white p-10 text-center">
          <BarChart3 size={36} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm font-medium text-stone-700 mb-1">{t("adCreative.overview.noCampaigns", "Ingen kampanjer ennå")}</p>
          <p className="text-xs text-stone-400 mb-4">{t("adCreative.overview.noCampaignsHint", "Opprett en kampanje direkte her for å starte tracking")}</p>
          <button
            onClick={() => setShowNewCampaign(true)}
            className="text-xs px-3 py-2 bg-[#D4AF37] text-[#1C1C1C] font-medium hover:bg-[#C4A030] transition-colors"
            data-testid="button-create-first-campaign-overview"
          >
            <Plus size={12} className="inline mr-1" />{t("adCreativeStudioTabOverview.opprettFoersteKampanje")}
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {fullCampaigns.map(c => {
            const funnel = funnelStats.find(f => f.campaignId === c.id);
            const variants = allVariants.filter(v => v.campaignId === c.id);
            const totalClicks = variants.reduce((s, v) => s + (v.clicks || 0), 0);
            const totalImpressions = variants.reduce((s, v) => s + (v.impressions || 0), 0);
            const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(1) : "0";
            const cpa = c.totalConversions > 0 ? Math.round(c.totalSpend / c.totalConversions) : 0;
            const isExpanded = expandedIds.has(c.id);
            const checkoutStart = funnel?.checkoutStart || 0;
            const purchases = funnel?.checkoutComplete || c.totalConversions || 0;
            const funnelMax = Math.max(totalImpressions, totalClicks, checkoutStart, purchases, 1);
            const isAddingVariant = addingVariantCampaignId === c.id;

            return (
              <div key={c.id} className="bg-white border border-stone-200" data-testid={`overview-campaign-${c.id}`}>
                <div className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex items-center gap-1.5 pt-0.5 shrink-0">
                      <span className={`inline-block w-2 h-2 ${STATUS_DOT[c.status] || "bg-stone-300"}`} />
                      <span className="text-[10px] text-stone-500">{PLATFORM_BADGE[c.platform] || c.platform}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-stone-800 truncate">{c.name}</p>
                      <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                        {[
                          { icon: <Eye size={10} />, val: totalImpressions > 0 ? totalImpressions.toLocaleString("nb-NO") : "–", tip: "Imp." },
                          { icon: <MousePointerClick size={10} />, val: totalClicks > 0 ? totalClicks.toLocaleString("nb-NO") : "–", tip: "Klikk" },
                          { icon: <Percent size={10} />, val: `${ctr}%`, tip: "CTR" },
                          { icon: <ShoppingCart size={10} />, val: checkoutStart > 0 ? String(checkoutStart) : "–", tip: "Kurv" },
                          { icon: <Target size={10} />, val: purchases > 0 ? String(purchases) : "–", tip: "Kjøp" },
                          { icon: <TrendingUp size={10} />, val: c.totalRevenue > 0 ? `${c.totalRevenue.toLocaleString("nb-NO")} kr` : "–", tip: "Omsetn." },
                          { icon: <DollarSign size={10} />, val: cpa > 0 ? `${cpa} kr` : "–", tip: "CPA" },
                        ].map(m => (
                          <span key={m.tip} className="flex items-center gap-1 text-[10px] text-stone-500">
                            {m.icon}
                            <span className="text-stone-400">{m.tip}</span>
                            <span className="font-medium text-stone-700">{m.val}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      onClick={() => toggleExpand(c.id)}
                      className="shrink-0 p-1 hover:bg-stone-100 transition-colors"
                      data-testid={`button-expand-${c.id}`}
                    >
                      <ChevronDown size={14} className={`text-stone-400 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center gap-1">
                    {[
                      { label: "Imp.", val: totalImpressions, color: "bg-stone-300" },
                      { label: "Klikk", val: totalClicks, color: "bg-stone-500" },
                      { label: "Kurv", val: checkoutStart, color: "bg-[#D4AF37]" },
                      { label: "Kjøp", val: purchases, color: "bg-[#D4AF37]" },
                    ].map((f, fi, arr) => (
                      <div key={f.label} className="flex items-center gap-1">
                        <div className="relative h-2 overflow-hidden" style={{ width: `${Math.max(12, Math.round((f.val / funnelMax) * 80))}px` }}>
                          <div className={`h-full w-full ${f.color}`} />
                        </div>
                        <span className="text-[9px] text-stone-400">{f.label}</span>
                        {fi < arr.length - 1 && <ArrowRight size={8} className="text-stone-300" />}
                      </div>
                    ))}
                  </div>
                </div>

                {isExpanded && (
                  <CampaignExpandedContent
                    campaignId={c.id}
                    variants={variants}
                    updatingVariant={updatingVariant}
                    previewVariantId={previewVariantId}
                    setPreviewVariantId={setPreviewVariantId}
                    updateVariantStatus={updateVariantStatus}
                    isAddingVariant={isAddingVariant}
                    setAddingVariantCampaignId={setAddingVariantCampaignId}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
