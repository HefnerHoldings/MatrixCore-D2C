import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { CampaignPagePreview } from "@/components/admin/CampaignPagePreview";
import {
  FileText, Newspaper, Star, ArrowRight, ArrowLeft, Check, Loader2, Eye,
  Copy, BarChart3, Globe, Pencil, Trash2, ExternalLink, AlertCircle, RefreshCw
} from "lucide-react";
import type { CampaignPage } from "@shared/schema";

const PAGE_TYPES = [
  { value: "conversion_lp", label: "Conversion LP", description: "Kort, CTA-fokusert side", icon: FileText },
  { value: "native_advertorial", label: "Native Advertorial", description: "Avismatchende stil med artikkelformat", icon: Newspaper },
  { value: "editorial_review", label: "Editorial Review", description: "Dag-for-dag test med score og sammenligning", icon: Star },
] as const;

const TONES = ["Premium og troverdig", "Vennlig og tilgjengelig", "Vitenskapelig og informativ", "Personlig og inspirerende", "Urgent og handlingsdrevet"];

interface WizardState {
  step: number;
  pageType: string;
  angle: string;
  tone: string;
  slug: string;
  campaignId: string;
  adCopyText: string;
  productProfile: {
    name: string;
    description: string;
    ingredients: string;
    price: string;
    usp: string;
  };
}

function CampaignPageList({ onCreateNew }: { onCreateNew: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { data: pages = [], isLoading } = useQuery<CampaignPage[]>({
    queryKey: ["campaign-pages"],
    queryFn: async () => {
      const res = await fetch("/api/campaign-pages");
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/campaign-pages/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaign-pages"] });
      toast({ title: t("pages.campaignWizard.toast.deleted", "Kampanjeside slettet") });
    },
  });

  const publishMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const res = await fetch(`/api/campaign-pages/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaign-pages"] });
      toast({ title: t("pages.campaignWizard.toast.statusUpdated", "Status oppdatert") });
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/campaign-pages/${id}/duplicate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variantLabel: "B" }),
      });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaign-pages"] });
      toast({ title: t("pages.campaignWizard.toast.abCreated", "A/B-variant opprettet") });
    },
  });

  const statusColors: Record<string, string> = {
    draft: "bg-stone-100 text-stone-700",
    review: "bg-stone-100 text-stone-700",
    published: "bg-stone-100 text-stone-800",
    archived: "bg-stone-200 text-stone-500",
  };

  const statusLabels: Record<string, string> = {
    draft: t("pages.campaignWizard.status.draft", "Utkast"),
    review: t("pages.campaignWizard.status.review", "Til gjennomgang"),
    published: t("pages.campaignWizard.status.published", "Publisert"),
    archived: t("pages.campaignWizard.status.archived", "Arkivert"),
  };

  const typeLabels: Record<string, string> = {
    conversion_lp: t("pages.campaignWizard.pageTypes.conversionLp.label", "Conversion LP"),
    native_advertorial: t("pages.campaignWizard.pageTypes.nativeAdvertorial.label", "Native Advertorial"),
    editorial_review: t("pages.campaignWizard.pageTypes.editorialReview.label", "Editorial Review"),
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 animate-spin text-stone-400" />
      </div>
    );
  }

  return (
    <div data-testid="panel-campaign-pages-list">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-bold text-stone-800" data-testid="heading-campaign-pages">{t("pages.campaignWizard.list.heading", "Kampanjesider")}</h2>
          <p className="text-sm text-stone-500">{t("pages.campaignWizard.list.totalCount", "{{count}} sider totalt", { count: pages.length })}</p>
        </div>
        <Button onClick={onCreateNew} className="bg-[#D4AF37] hover:bg-[#C4A030] text-black font-bold" data-testid="button-new-campaign-page">
          <FileText className="w-4 h-4 mr-2" />
          {t("pages.campaignWizard.list.newPage", "Ny kampanjeside")}
        </Button>
      </div>

      {pages.length === 0 ? (
        <div className="text-center py-16 bg-stone-50 rounded-none border border-dashed border-stone-300">
          <FileText className="w-10 h-10 text-stone-300 mx-auto mb-3" />
          <p className="text-stone-500 mb-4">{t("pages.campaignWizard.list.empty", t("campaignPageWizard:ingenKampanjesiderEnnaa"))}</p>
          <Button onClick={onCreateNew} variant="outline" data-testid="button-create-first-page">{t("pages.campaignWizard.list.createFirst", t("campaignPageWizard:opprettDinFoersteKampanjeside"))}</Button>
        </div>
      ) : (
        <div className="space-y-3">
          {pages.map((page) => (
            <div key={page.id} className="bg-white border border-stone-200 rounded-none p-4 transition-colors" data-testid={`card-campaign-page-${page.id}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <h3 className="font-bold text-stone-800 truncate">{page.title}</h3>
                    <span className={`text-xs px-2 py-0.5 rounded-sm ${statusColors[page.status] || ''}`}>
                      {statusLabels[page.status] || page.status}
                    </span>
                    {page.abVariantOf && (
                      <span className="text-xs bg-stone-100 text-stone-700 px-2 py-0.5 rounded-sm">
                        {t("pages.campaignWizard.list.variantLabel", "Variant {{label}}", { label: page.abVariantLabel || 'B' })}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-stone-500">
                    <span>{typeLabels[page.pageType] || page.pageType}</span>
                    <span>/lp/{page.slug}</span>
                    {page.messageMatchScore != null && (
                      <span className={`font-medium ${page.messageMatchScore >= 80 ? 'text-[#D4AF37]' : page.messageMatchScore >= 60 ? 'text-stone-500' : 'text-stone-500'}`}>
                        {t("pages.campaignWizard.list.matchScore", "Match: {{score}}%", { score: page.messageMatchScore })}
                      </span>
                    )}
                    {page.views != null && <span>{t("pages.campaignWizard.list.viewsCount", "{{count}} visninger", { count: page.views })}</span>}
                  </div>
                  {page.conversionChecks && (
                    <div className="flex gap-1.5 mt-2">
                      {[
                        { key: 'hasHero', label: t("pages.campaignWizard.list.checks.hero", "Hero") },
                        { key: 'hasUsp', label: t("pages.campaignWizard.list.checks.usp", "USP") },
                        { key: 'hasSocialProof', label: t("pages.campaignWizard.list.checks.socialProof", "Social Proof") },
                        { key: 'hasCta', label: t("pages.campaignWizard.list.checks.cta", "CTA") },
                        { key: 'isMobileOptimized', label: t("pages.campaignWizard.list.checks.mobile", "Mobil") },
                      ].map(({ key, label }) => (
                        <span
                          key={key}
                          className={`text-[10px] px-1.5 py-0.5 rounded ${
                            (page.conversionChecks as Record<string, boolean>)?.[key]
                              ? 'bg-stone-100 text-stone-700'
                              : 'bg-stone-100 text-stone-500'
                          }`}
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {page.status === "published" && (
                    <a href={`/lp/${page.slug}`} target="_blank" rel="noopener" className="p-1.5 rounded hover:bg-stone-100" data-testid={`link-view-${page.id}`}>
                      <ExternalLink className="w-4 h-4 text-stone-400" />
                    </a>
                  )}
                  <button
                    onClick={() => duplicateMutation.mutate(page.id)}
                    className="p-1.5 rounded hover:bg-stone-100"
                    title={t("pages.campaignWizard.list.createAbVariant", "Opprett A/B-variant")}
                    data-testid={`button-duplicate-${page.id}`}
                  >
                    <Copy className="w-4 h-4 text-stone-400" />
                  </button>
                  {page.status === "draft" && (
                    <button
                      onClick={() => publishMutation.mutate({ id: page.id, status: "published" })}
                      className="p-1.5 rounded hover:bg-stone-50"
                      title={t("pages.campaignWizard.list.publish", "Publiser")}
                      data-testid={`button-publish-${page.id}`}
                    >
                      <Globe className="w-4 h-4 text-[#D4AF37]" />
                    </button>
                  )}
                  {page.status === "published" && (
                    <button
                      onClick={() => publishMutation.mutate({ id: page.id, status: "archived" })}
                      className="p-1.5 rounded hover:bg-stone-100"
                      title={t("pages.campaignWizard.list.archive", "Arkiver")}
                      data-testid={`button-archive-${page.id}`}
                    >
                      <BarChart3 className="w-4 h-4 text-stone-400" />
                    </button>
                  )}
                  <button
                    onClick={() => { if (confirm(t("pages.campaignWizard.list.confirmDelete", "Slett denne kampanjesiden?"))) deleteMutation.mutate(page.id); }}
                    className="p-1.5 rounded hover:bg-stone-50"
                    data-testid={`button-delete-${page.id}`}
                  >
                    <Trash2 className="w-4 h-4 text-stone-400" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MessageMatchPanel({ pageId }: { pageId: string }) {
  const { t } = useTranslation();
  const [adText, setAdText] = useState("");
  const { toast } = useToast();

  const matchMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/campaign-pages/${pageId}/message-match`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adText }),
      });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["campaign-pages"] });
      toast({ title: t("pages.campaignWizard.messageMatch.result", "Message Match: {{score}}%", { score: data.score }), description: data.suggestions?.[0] || t("pages.campaignWizard.messageMatch.evaluationDone", t("campaignPageWizard:evalueringFullfoert")) });
    },
  });

  return (
    <div className="bg-stone-50 rounded-none p-4 mt-4" data-testid="panel-message-match">
      <h4 className="font-bold text-sm text-stone-700 mb-2 flex items-center gap-2">
        <BarChart3 className="w-4 h-4" /> {t("pages.campaignWizard.messageMatch.title", "Message Match")}
      </h4>
      <Textarea
        value={adText}
        onChange={(e) => setAdText(e.target.value)}
        placeholder={t("pages.campaignWizard.messageMatch.placeholder", t("campaignPageWizard:limInnAnnonsetekstenForAa"))}
        className="mb-3"
        rows={3}
        data-testid="input-ad-text"
      />
      <Button
        onClick={() => matchMutation.mutate()}
        disabled={!adText.trim() || matchMutation.isPending}
        size="sm"
        variant="outline"
        data-testid="button-evaluate-match"
      >
        {matchMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <BarChart3 className="w-4 h-4 mr-2" />}
        {t("pages.campaignWizard.messageMatch.evaluate", "Evaluer match")}
      </Button>
      {matchMutation.data && (
        <div className="mt-3 text-sm">
          <div className={`font-bold ${matchMutation.data.score >= 80 ? 'text-[#D4AF37]' : matchMutation.data.score >= 60 ? 'text-stone-500' : 'text-stone-500'}`}>
            {t("pages.campaignWizard.messageMatch.score", "Score: {{score}}%", { score: matchMutation.data.score })}
          </div>
          {matchMutation.data.suggestions?.length > 0 && (
            <ul className="mt-2 space-y-1">
              {matchMutation.data.suggestions.map((s: string, i: number) => (
                <li key={i} className="text-stone-600 flex items-start gap-1">
                  <AlertCircle className="w-3 h-3 mt-0.5 text-stone-400 shrink-0" />{s}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function CampaignPageWizard() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"list" | "wizard" | "preview">("list");
  const [generatedPage, setGeneratedPage] = useState<CampaignPage | null>(null);
  const { toast } = useToast();

  const [wizard, setWizard] = useState<WizardState>({
    step: 1,
    pageType: "conversion_lp",
    angle: "",
    tone: TONES[0],
    slug: "",
    campaignId: "",
    adCopyText: "",
    productProfile: {
      name: "Royal Tan",
      description: t("campaignPageWizard:norskPremiumBetakarotentilskuddSomGir"),
      ingredients: "Betakaroten 20mg, Kollagen 300mg, Vitamin C 200mg, Kobber 1mg, Piperin 1.5mg",
      price: "349,- (intro 179,-)",
      usp: "Den eneste betakaroten-formelen med kollagen og svart gulrot for dyp, gylden brunfarge",
    },
  });

  const { data: campaigns = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["admin-campaigns-list"],
    queryFn: async () => {
      const res = await fetch("/api/ad-campaigns");
      if (!res.ok) return [];
      return res.json();
    },
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/campaign-pages/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pageType: wizard.pageType,
          angle: wizard.angle,
          tone: wizard.tone,
          slug: wizard.slug || undefined,
          campaignId: wizard.campaignId || undefined,
          adCopyText: wizard.adCopyText || undefined,
          productProfile: wizard.productProfile,
          brandRules: {
            approvedClaims: ["bidrar til normal hud", t("campaignPageWizard:naturligGloed"), t("campaignPageWizard:straaleInnenfra")],
            forbiddenClaims: ["kurerer", "helbreder", "behandler", "medisinsk"],
          },
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to generate");
      }
      return res.json() as Promise<CampaignPage>;
    },
    onSuccess: (page) => {
      setGeneratedPage(page);
      setWizard(prev => ({ ...prev, step: 4 }));
      queryClient.invalidateQueries({ queryKey: ["campaign-pages"] });
      toast({ title: t("pages.campaignWizard.toast.generatedTitle", "Kampanjeside generert!") });
    },
    onError: (err: Error) => {
      toast({ title: t("pages.campaignWizard.toast.errorTitle", "Feil"), description: err.message, variant: "destructive" });
    },
  });

  const updateField = <K extends keyof WizardState>(key: K, value: WizardState[K]) => {
    setWizard(prev => ({ ...prev, [key]: value }));
  };

  if (mode === "list") {
    return <CampaignPageList onCreateNew={() => setMode("wizard")} />;
  }

  if (mode === "preview" && generatedPage) {
    return (
      <div data-testid="panel-campaign-page-preview">
        <div className="flex items-center justify-between mb-4">
          <Button variant="outline" onClick={() => setMode("wizard")} data-testid="button-back-to-wizard">
            <ArrowLeft className="w-4 h-4 mr-2" /> Tilbake
          </Button>
          <div className="flex gap-2">
            <MessageMatchPanel pageId={generatedPage.id} />
          </div>
        </div>
        <div className="border border-stone-200 rounded-none overflow-hidden">
          <CampaignPagePreview page={generatedPage} />
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto" data-testid="panel-campaign-page-wizard">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-bold text-stone-800">{t("pages.campaignWizard.wizard.newPage", "Ny kampanjeside")}</h2>
          <p className="text-sm text-stone-500">{t("pages.campaignWizard.wizard.stepOf", "Steg {{step}} av {{total}}", { step: wizard.step, total: 4 })}</p>
        </div>
        <Button variant="ghost" onClick={() => { setMode("list"); setWizard(prev => ({ ...prev, step: 1 })); }} data-testid="button-cancel-wizard">
          {t("pages.campaignWizard.wizard.cancel", "Avbryt")}
        </Button>
      </div>

      <div className="flex gap-2 mb-8">
        {[1, 2, 3, 4].map(s => (
          <div key={s} className={`h-1.5 flex-1 rounded-full ${s <= wizard.step ? 'bg-[#D4AF37]' : 'bg-stone-200'}`} />
        ))}
      </div>

      {wizard.step === 1 && (
        <div className="space-y-6" data-testid="wizard-step-1">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-3">{t("pages.campaignWizard.wizard.selectType", "Velg sidetype")}</label>
            <div className="grid grid-cols-3 gap-3">
              {PAGE_TYPES.map(pt => (
                <button
                  key={pt.value}
                  onClick={() => updateField("pageType", pt.value)}
                  className={`p-4 rounded-none border-2 text-left transition-all ${
                    wizard.pageType === pt.value
                      ? 'border-[#D4AF37] bg-[#D4AF37]/5'
                      : 'border-stone-200 hover:border-stone-300'
                  }`}
                  data-testid={`button-type-${pt.value}`}
                >
                  <pt.icon className={`w-5 h-5 mb-2 ${wizard.pageType === pt.value ? 'text-[#D4AF37]' : 'text-stone-400'}`} />
                  <p className="font-bold text-sm text-stone-800">{pt.label}</p>
                  <p className="text-xs text-stone-500 mt-1">{pt.description}</p>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">{t("pages.campaignWizard.wizard.linkCampaign", "Tilknytt kampanje (valgfritt)")}</label>
            <select
              value={wizard.campaignId}
              onChange={(e) => updateField("campaignId", e.target.value)}
              className="w-full border border-stone-300 rounded-sm px-3 py-2 text-sm"
              data-testid="select-campaign"
            >
              <option value="">{t("campaignPageWizard:tPagesCampaignwizardWizardNocampaign")}</option>
              {campaigns.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div className="flex justify-end">
            <Button onClick={() => updateField("step", 2)} className="bg-[#D4AF37] hover:bg-[#C4A030] text-black" data-testid="button-step-next">
              {t("pages.campaignWizard.wizard.next", "Neste")} <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </div>
      )}

      {wizard.step === 2 && (
        <div className="space-y-6" data-testid="wizard-step-2">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">{t("pages.campaignWizard.wizard.angleLabel", "Vinkling / Angle *")}</label>
            <Textarea
              value={wizard.angle}
              onChange={(e) => updateField("angle", e.target.value)}
              placeholder={t("pages.campaignWizard.wizard.anglePlaceholder", t("campaignPageWizard:fEksVitenskapeligForklaringAv"))}
              rows={3}
              data-testid="input-angle"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">{t("pages.campaignWizard.wizard.tone", "Tone")}</label>
            <div className="flex flex-wrap gap-2">
              {TONES.map(tn => (
                <button
                  key={tn}
                  onClick={() => updateField("tone", tn)}
                  className={`text-xs px-3 py-1.5 rounded-sm border transition-all ${
                    wizard.tone === tn
                      ? 'border-[#D4AF37] bg-[#D4AF37]/10 text-[#D4AF37]'
                      : 'border-stone-300 text-stone-600 hover:border-stone-400'
                  }`}
                  data-testid={`button-tone-${tn.substring(0, 10)}`}
                >
                  {tn}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">{t("pages.campaignWizard.wizard.slugLabel", "UTM-slug (valgfritt)")}</label>
            <Input
              value={wizard.slug}
              onChange={(e) => updateField("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
              placeholder={t("pages.campaignWizard.wizard.slugPlaceholder", "F.eks: sommerglod-2026")}
              data-testid="input-slug"
            />
            <p className="text-xs text-stone-400 mt-1">{t("pages.campaignWizard.wizard.slugHelp", "Blir /lp/{{slug}}", { slug: wizard.slug || t("pages.campaignWizard.wizard.slugAuto", "[auto-generert]") })}</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">{t("pages.campaignWizard.wizard.adCopyLabel", "Annonsetekst for message-match (valgfritt)")}</label>
            <Textarea
              value={wizard.adCopyText}
              onChange={(e) => updateField("adCopyText", e.target.value)}
              placeholder={t("pages.campaignWizard.wizard.adCopyPlaceholder", "Lim inn annonseteksten som skal lede til denne landingssiden...")}
              rows={2}
              data-testid="input-ad-copy"
            />
          </div>

          <div className="flex justify-between">
            <Button variant="outline" onClick={() => updateField("step", 1)} data-testid="button-step-back">
              <ArrowLeft className="w-4 h-4 mr-2" /> {t("pages.campaignWizard.wizard.back", "Tilbake")}
            </Button>
            <Button
              onClick={() => updateField("step", 3)}
              disabled={!wizard.angle.trim()}
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              data-testid="button-step-next"
            >
              {t("pages.campaignWizard.wizard.next", "Neste")} <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </div>
      )}

      {wizard.step === 3 && (
        <div className="space-y-6" data-testid="wizard-step-3">
          <div className="bg-stone-50 rounded-none p-4 space-y-3">
            <h3 className="font-bold text-sm text-stone-700">{t("pages.campaignWizard.wizard.productProfile", "Produktprofil")}</h3>
            <Input
              value={wizard.productProfile.name}
              onChange={(e) => updateField("productProfile", { ...wizard.productProfile, name: e.target.value })}
              placeholder={t("pages.campaignWizard.wizard.productName", "Produktnavn")}
              data-testid="input-product-name"
            />
            <Textarea
              value={wizard.productProfile.description}
              onChange={(e) => updateField("productProfile", { ...wizard.productProfile, description: e.target.value })}
              placeholder={t("pages.campaignWizard.wizard.productDescription", "Produktbeskrivelse")}
              rows={2}
              data-testid="input-product-description"
            />
            <Input
              value={wizard.productProfile.price}
              onChange={(e) => updateField("productProfile", { ...wizard.productProfile, price: e.target.value })}
              placeholder={t("pages.campaignWizard.wizard.price", "Pris")}
              data-testid="input-product-price"
            />
          </div>

          <div className="bg-[#D4AF37]/5 border border-[#D4AF37]/20 rounded-none p-4">
            <h3 className="font-bold text-sm text-stone-700 mb-2">{t("pages.campaignWizard.wizard.summary", "Oppsummering")}</h3>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div><span className="text-stone-500">{t("pages.campaignWizard.wizard.summaryType", "Type:")}</span> <span className="font-medium">{PAGE_TYPES.find(pt => pt.value === wizard.pageType)?.label}</span></div>
              <div><span className="text-stone-500">{t("pages.campaignWizard.wizard.summaryTone", "Tone:")}</span> <span className="font-medium">{wizard.tone}</span></div>
              <div className="col-span-2"><span className="text-stone-500">{t("pages.campaignWizard.wizard.summaryAngle", "Vinkling:")}</span> <span className="font-medium">{wizard.angle}</span></div>
              {wizard.slug && <div className="col-span-2"><span className="text-stone-500">{t("pages.campaignWizard.wizard.summarySlug", "Slug:")}</span> <span className="font-medium">/lp/{wizard.slug}</span></div>}
            </div>
          </div>

          <div className="flex justify-between">
            <Button variant="outline" onClick={() => updateField("step", 2)} data-testid="button-step-back">
              <ArrowLeft className="w-4 h-4 mr-2" /> {t("pages.campaignWizard.wizard.back", "Tilbake")}
            </Button>
            <Button
              onClick={() => generateMutation.mutate()}
              disabled={generateMutation.isPending}
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              data-testid="button-generate-page"
            >
              {generateMutation.isPending ? (
                <><Loader2 className="w-4 h-4 animate-spin mr-2" /> {t("pages.campaignWizard.wizard.generating", "Genererer...")}</>
              ) : (
                <><RefreshCw className="w-4 h-4 mr-2" /> {t("pages.campaignWizard.wizard.generate", "Generer kampanjeside")}</>
              )}
            </Button>
          </div>
        </div>
      )}

      {wizard.step === 4 && generatedPage && (
        <div className="space-y-6" data-testid="wizard-step-4">
          <div className="bg-stone-50 border border-stone-200 rounded-none p-4 flex items-start gap-3">
            <Check className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-stone-800">{t("pages.campaignWizard.wizard.generated", "Kampanjeside generert!")}</p>
              <p className="text-sm text-stone-700">{t("pages.campaignWizard.wizard.generatedDesc", t("campaignPageWizard:forhaandsvisSidenOgPubliserNaar"))}</p>
            </div>
          </div>

          {generatedPage.conversionChecks && (
            <div className="bg-white border border-stone-200 rounded-none p-4">
              <h4 className="font-bold text-sm text-stone-700 mb-3">{t("pages.campaignWizard.wizard.conversionChecks", "Konverteringselement-sjekk")}</h4>
              <div className="grid grid-cols-5 gap-2">
                {[
                  { key: 'hasHero', label: t("pages.campaignWizard.list.checks.hero", "Hero") },
                  { key: 'hasUsp', label: t("pages.campaignWizard.list.checks.usp", "USP") },
                  { key: 'hasSocialProof', label: t("pages.campaignWizard.list.checks.socialProof", "Social Proof") },
                  { key: 'hasCta', label: t("pages.campaignWizard.list.checks.cta", "CTA") },
                  { key: 'isMobileOptimized', label: t("pages.campaignWizard.list.checks.mobile", "Mobil") },
                ].map(({ key, label }) => (
                  <div
                    key={key}
                    className={`text-center p-2 rounded ${
                      (generatedPage.conversionChecks as Record<string, boolean>)?.[key]
                        ? 'bg-stone-50 text-stone-700'
                        : 'bg-stone-50 text-stone-500'
                    }`}
                  >
                    <Check className={`w-4 h-4 mx-auto mb-1 ${(generatedPage.conversionChecks as Record<string, boolean>)?.[key] ? '' : 'opacity-30'}`} />
                    <p className="text-xs font-medium">{label}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <MessageMatchPanel pageId={generatedPage.id} />

          <div className="flex items-center justify-between">
            <Button variant="outline" onClick={() => setMode("preview")} data-testid="button-preview-page">
              <Eye className="w-4 h-4 mr-2" /> {t("pages.campaignWizard.wizard.preview", t("campaignPageWizard:forhaandsvis"))}
            </Button>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => { setMode("list"); setWizard(prev => ({ ...prev, step: 1 })); setGeneratedPage(null); }}
                data-testid="button-finish"
              >
                {t("pages.campaignWizard.wizard.finish", "Ferdig")}
              </Button>
              <Button
                onClick={async () => {
                  await fetch(`/api/campaign-pages/${generatedPage.id}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ status: "published" }),
                  });
                  queryClient.invalidateQueries({ queryKey: ["campaign-pages"] });
                  toast({ title: t("pages.campaignWizard.toast.publishedTitle", "Kampanjeside publisert!"), description: `/lp/${generatedPage.slug}` });
                  setMode("list");
                  setWizard(prev => ({ ...prev, step: 1 }));
                  setGeneratedPage(null);
                }}
                className="bg-[#C4A030] hover:bg-stone-700 text-white"
                data-testid="button-publish-page"
              >
                <Globe className="w-4 h-4 mr-2" /> {t("pages.campaignWizard.wizard.publish", "Publiser")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
