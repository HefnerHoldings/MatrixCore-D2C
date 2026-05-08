import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { defaultSiteSettings, type SiteSettings } from "@shared/theme-config";
import { Save, Globe, Mail, Phone, MapPin, Share2, Search, Loader2, CheckCircle2, Upload, X, Image as ImageIcon, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
function mergeWithDefaults(saved: Record<string, string | null>): SiteSettings {
  const result = { ...defaultSiteSettings };
  for (const key of Object.keys(defaultSiteSettings) as (keyof SiteSettings)[]) {
    if (key in saved && saved[key] !== undefined) {
      (result as any)[key] = saved[key];
    }
  }
  return result;
}

export function SiteSettingsTab() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<SiteSettings>(defaultSiteSettings);
  const [hasChanges, setHasChanges] = useState(false);

  const { data: savedSettings, isLoading } = useQuery<Record<string, string | null>>({
    queryKey: ["site-settings"],
    queryFn: () => apiRequest<Record<string, string | null>>("/api/admin/site-settings"),
  });

  useEffect(() => {
    if (savedSettings) {
      setForm(mergeWithDefaults(savedSettings));
      setHasChanges(false);
    }
  }, [savedSettings]);

  const saveMutation = useMutation({
    mutationFn: (data: SiteSettings) =>
      apiRequest("/api/admin/site-settings", {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["site-settings"] });
      setHasChanges(false);
      toast({ title: "Innstillinger lagret", description: "Nettstedsinnstillingene ble oppdatert." });
    },
    onError: (error: Error) => {
      toast({ title: "Feil", description: error.message, variant: "destructive" });
    },
  });

  const updateField = (key: keyof SiteSettings, value: string | null) => {
    setForm(prev => ({ ...prev, [key]: value }));
    setHasChanges(true);
  };

  const handleSave = () => {
    saveMutation.mutate(form);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const ogImageInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadingOg, setUploadingOg] = useState(false);

  const handleLogoUpload = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast({ title: "Ugyldig fil", description: "Bare bildefiler er tillatt (PNG, JPG, WebP).", variant: "destructive" });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "For stor fil", description: "Maks filstørrelse er 5 MB.", variant: "destructive" });
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/site-settings/upload", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ||  t("siteSettingsTab.feilResstatus", { resstatus: res.status }));
      }
      const { imageUrl } = await res.json();
      updateField("logoUrl", imageUrl);
      toast({ title: "Logo lastet opp" });
    } catch (err: any) {
      toast({ title: "Opplasting feilet", description: err?.message || "Kunne ikke laste opp logo.", variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const handleOgImageUpload = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast({ title: "Ugyldig fil", description: "Bare bildefiler er tillatt (PNG, JPG, WebP).", variant: "destructive" });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "For stor fil", description: "Maks filstørrelse er 5 MB.", variant: "destructive" });
      return;
    }

    setUploadingOg(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/site-settings/upload", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ||  t("siteSettingsTab.feilResstatus", { resstatus: res.status }));
      }
      const { imageUrl } = await res.json();
      updateField("seoOgImage", imageUrl);
      toast({ title: "OG-bilde lastet opp" });
    } catch (err: any) {
      toast({ title: "Opplasting feilet", description: err?.message || "Kunne ikke laste opp OG-bilde.", variant: "destructive" });
    } finally {
      setUploadingOg(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20" data-testid="panel-site-settings-loading">
        <Loader2 className="animate-spin text-stone-400" size={24} />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-3xl" data-testid="panel-site-settings">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-serif">Nettstedsinnstillinger</h2>
          <p className="text-sm text-stone-500 mt-1">{"Administrer nettstedets identitet, kontaktinfo, sosiale medier og SEO-standarder."}</p>
        </div>
        <Button
          onClick={handleSave}
          disabled={!hasChanges || saveMutation.isPending}
          className="gap-2"
          data-testid="button-save-site-settings"
        >
          {saveMutation.isPending ? (
            <Loader2 size={16} className="animate-spin" />
          ) : hasChanges ? (
            <Save size={16} />
          ) : (
            <CheckCircle2 size={16} />
          )}
          {saveMutation.isPending ? "Lagrer..." : hasChanges ? "Lagre endringer" : "Lagret"}
        </Button>
      </div>

      <section className="bg-white border border-stone-200 p-6 space-y-4">
        <div className="flex items-center gap-2 mb-2">
          <Globe size={18} className="text-[#D4AF37]" />
          <h3 className="font-semibold text-sm uppercase tracking-wide text-stone-700">Identitet</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="siteName">Nettstedsnavn</Label>
            <Input
              id="siteName"
              value={form.siteName}
              onChange={e => updateField("siteName", e.target.value)}
              placeholder="Royal Tan"
              data-testid="input-site-name"
            />
          </div>
          <div>
            <Label htmlFor="companyName">Firmanavn</Label>
            <Input
              id="companyName"
              value={form.companyName}
              onChange={e => updateField("companyName", e.target.value)}
              placeholder="Vita Pura AS"
              data-testid="input-company-name"
            />
          </div>
        </div>
        <div>
          <Label htmlFor="tagline">Tagline / Slagord</Label>
          <Input
            id="tagline"
            value={form.tagline}
            onChange={e => updateField("tagline", e.target.value)}
            placeholder={"Solbrun sommerglød – innenfra"}
            data-testid="input-tagline"
          />
        </div>
        <div>
          <Label>Logo</Label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleLogoUpload(f);
              e.target.value = "";
            }}
          />
          {form.logoUrl ? (
            <div className="flex items-center gap-3 mt-1">
              <div className="w-16 h-16 border border-stone-200 bg-stone-50 flex items-center justify-center overflow-hidden">
                <img
                  src={form.logoUrl}
                  alt="Logo"
                  className="max-w-full max-h-full object-contain"
                  data-testid="img-logo-preview"
                />
              </div>
              <div className="flex flex-col gap-1">
                <p className="text-xs text-stone-500 truncate max-w-[200px]">{form.logoUrl}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="text-xs text-[#D4AF37] hover:underline flex items-center gap-1"
                    data-testid="button-change-logo"
                  >
                    {uploading ? <Loader2 size={10} className="animate-spin" /> : <Upload size={10} />}
                    Bytt
                  </button>
                  <button
                    type="button"
                    onClick={() => updateField("logoUrl", null)}
                    className="text-xs text-stone-400 hover:text-stone-500 flex items-center gap-1"
                    data-testid="button-remove-logo"
                  >
                    <X size={10} /> Fjern
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="mt-1 w-full border border-dashed border-stone-300 bg-stone-50 hover:bg-stone-100 transition-colors py-6 flex flex-col items-center gap-2 text-stone-500"
              data-testid="button-upload-logo"
            >
              {uploading ? (
                <Loader2 size={20} className="animate-spin text-[#D4AF37]" />
              ) : (
                <ImageIcon size={20} className="text-stone-400" />
              )}
              <span className="text-sm">{uploading ? "Laster opp..." : "Klikk for å laste opp logo"}</span>
              <span className="text-xs text-stone-400">PNG, JPG, WebP eller SVG · Maks 5 MB</span>
            </button>
          )}
        </div>
      </section>

      <section className="bg-white border border-stone-200 p-6 space-y-4">
        <div className="flex items-center gap-2 mb-2">
          <MapPin size={18} className="text-[#D4AF37]" />
          <h3 className="font-semibold text-sm uppercase tracking-wide text-stone-700">Kontaktinformasjon</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="contactEmail">
              <span className="flex items-center gap-1"><Mail size={12} /> E-post</span>
            </Label>
            <Input
              id="contactEmail"
              type="email"
              value={form.contactEmail}
              onChange={e => updateField("contactEmail", e.target.value)}
              placeholder="support@vitapura.com"
              data-testid="input-contact-email"
            />
          </div>
          <div>
            <Label htmlFor="contactPhone">
              <span className="flex items-center gap-1"><Phone size={12} /> Telefon</span>
            </Label>
            <Input
              id="contactPhone"
              value={form.contactPhone}
              onChange={e => updateField("contactPhone", e.target.value)}
              placeholder="+47 37 00 59 23"
              data-testid="input-contact-phone"
            />
          </div>
        </div>
        <div>
          <Label htmlFor="contactAddress">Adresse</Label>
          <Input
            id="contactAddress"
            value={form.contactAddress}
            onChange={e => updateField("contactAddress", e.target.value)}
            placeholder={"Bjørumsvegen 15"}
            data-testid="input-contact-address"
          />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="contactZipCode">Postnummer</Label>
            <Input
              id="contactZipCode"
              value={form.contactZipCode}
              onChange={e => updateField("contactZipCode", e.target.value)}
              placeholder="4820"
              data-testid="input-contact-zipcode"
            />
          </div>
          <div>
            <Label htmlFor="contactCity">Sted</Label>
            <Input
              id="contactCity"
              value={form.contactCity}
              onChange={e => updateField("contactCity", e.target.value)}
              placeholder="Froland"
              data-testid="input-contact-city"
            />
          </div>
        </div>
      </section>

      <section className="bg-white border border-stone-200 p-6 space-y-4">
        <div className="flex items-center gap-2 mb-2">
          <Share2 size={18} className="text-[#D4AF37]" />
          <h3 className="font-semibold text-sm uppercase tracking-wide text-stone-700">Sosiale medier</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="socialFacebook">Facebook</Label>
            <Input
              id="socialFacebook"
              value={form.socialFacebook || ""}
              onChange={e => updateField("socialFacebook", e.target.value || null)}
              placeholder="https://facebook.com/..."
              data-testid="input-social-facebook"
            />
          </div>
          <div>
            <Label htmlFor="socialInstagram">Instagram</Label>
            <Input
              id="socialInstagram"
              value={form.socialInstagram || ""}
              onChange={e => updateField("socialInstagram", e.target.value || null)}
              placeholder="https://instagram.com/..."
              data-testid="input-social-instagram"
            />
          </div>
          <div>
            <Label htmlFor="socialTiktok">TikTok</Label>
            <Input
              id="socialTiktok"
              value={form.socialTiktok || ""}
              onChange={e => updateField("socialTiktok", e.target.value || null)}
              placeholder="https://tiktok.com/@..."
              data-testid="input-social-tiktok"
            />
          </div>
          <div>
            <Label htmlFor="socialYoutube">YouTube</Label>
            <Input
              id="socialYoutube"
              value={form.socialYoutube || ""}
              onChange={e => updateField("socialYoutube", e.target.value || null)}
              placeholder="https://youtube.com/..."
              data-testid="input-social-youtube"
            />
          </div>
        </div>
      </section>

      <section className="bg-white border border-stone-200 p-6 space-y-4">
        <div className="flex items-center gap-2 mb-2">
          <Search size={18} className="text-[#D4AF37]" />
          <h3 className="font-semibold text-sm uppercase tracking-wide text-stone-700">SEO-standarder</h3>
        </div>
        <div>
          <Label htmlFor="seoDefaultTitle">Standard meta-tittel</Label>
          <Input
            id="seoDefaultTitle"
            value={form.seoDefaultTitle}
            onChange={e => updateField("seoDefaultTitle", e.target.value)}
            placeholder="Betakaroten | Norges beste kosttilskudd..."
            data-testid="input-seo-default-title"
          />
          <p className="text-xs text-stone-400 mt-1">{form.seoDefaultTitle.length}/70 tegn</p>
        </div>
        <div>
          <Label htmlFor="seoDefaultDescription">Standard meta-beskrivelse</Label>
          <Textarea
            id="seoDefaultDescription"
            value={form.seoDefaultDescription}
            onChange={e => updateField("seoDefaultDescription", e.target.value)}
            placeholder="Oppdag Norges mest effektive..."
            rows={3}
            data-testid="input-seo-default-description"
          />
          <p className="text-xs text-stone-400 mt-1">{form.seoDefaultDescription.length}/160 tegn</p>
        </div>
        <div>
          <Label htmlFor="seoDefaultKeywords">{"Standard nøkkelord"}</Label>
          <Input
            id="seoDefaultKeywords"
            value={form.seoDefaultKeywords}
            onChange={e => updateField("seoDefaultKeywords", e.target.value)}
            placeholder="betakaroten, kosttilskudd..."
            data-testid="input-seo-default-keywords"
          />
        </div>
        <div>
          <Label>Standard OG-bilde</Label>
          <input
            ref={ogImageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleOgImageUpload(f);
              e.target.value = "";
            }}
          />
          {form.seoOgImage ? (
            <div className="flex items-center gap-3 mt-1">
              <div className="w-24 h-14 border border-stone-200 bg-stone-50 flex items-center justify-center overflow-hidden">
                <img
                  src={form.seoOgImage}
                  alt="OG-bilde"
                  className="max-w-full max-h-full object-contain"
                  data-testid="img-og-image-preview"
                />
              </div>
              <div className="flex flex-col gap-1">
                <p className="text-xs text-stone-500 truncate max-w-[200px]">{form.seoOgImage}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => ogImageInputRef.current?.click()}
                    disabled={uploadingOg}
                    className="text-xs text-[#D4AF37] hover:underline flex items-center gap-1"
                    data-testid="button-change-og-image"
                  >
                    {uploadingOg ? <Loader2 size={10} className="animate-spin" /> : <Upload size={10} />}
                    Bytt
                  </button>
                  <button
                    type="button"
                    onClick={() => updateField("seoOgImage", null)}
                    className="text-xs text-stone-400 hover:text-stone-500 flex items-center gap-1"
                    data-testid="button-remove-og-image"
                  >
                    <X size={10} /> Fjern
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => ogImageInputRef.current?.click()}
              disabled={uploadingOg}
              className="mt-1 w-full border border-dashed border-stone-300 bg-stone-50 hover:bg-stone-100 transition-colors py-6 flex flex-col items-center gap-2 text-stone-500"
              data-testid="button-upload-og-image"
            >
              {uploadingOg ? (
                <Loader2 size={20} className="animate-spin text-[#D4AF37]" />
              ) : (
                <ImageIcon size={20} className="text-stone-400" />
              )}
              <span className="text-sm">{uploadingOg ? "Laster opp..." : "Klikk for å laste opp OG-bilde"}</span>
              <span className="text-xs text-stone-400">PNG, JPG eller WebP · Anbefalt 1200×630 px</span>
            </button>
          )}
        </div>
      </section>

      <section className="space-y-4" data-testid="section-campaign-settings">
        <div className="flex items-center gap-2 pb-2 border-b border-stone-200">
          <Globe size={16} className="text-[#D4AF37]" />
          <h3 className="font-medium text-stone-900">Kampanjeautomatisering</h3>
        </div>
        <p className="text-xs text-stone-500">
          {"Når en artikkel publiseres, kan systemet automatisk foreslå et kampanjeutkast med annonservinklinger og kopitekst."}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="campaignAutoSuggest" className="text-xs font-medium text-stone-700">
              Automatiske kampanjeforslag
            </Label>
            <select
              id="campaignAutoSuggest"
              value={form.campaignAutoSuggest || "true"}
              onChange={e => {
                setForm(prev => ({ ...prev, campaignAutoSuggest: e.target.value }));
                setHasChanges(true);
              }}
              className="mt-1 w-full border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-[#D4AF37] bg-white"
              data-testid="select-campaign-auto-suggest"
            >
              <option value="true">Aktivert</option>
              <option value="false">Deaktivert</option>
            </select>
            <p className="text-[10px] text-stone-400 mt-1">Generer kampanjeutkast automatisk ved publisering av artikler.</p>
          </div>
          <div>
            <Label htmlFor="campaignDefaultPlatforms" className="text-xs font-medium text-stone-700">
              Standardplattformer
            </Label>
            <Input
              id="campaignDefaultPlatforms"
              value={form.campaignDefaultPlatforms || "facebook,vg_native"}
              onChange={e => {
                setForm(prev => ({ ...prev, campaignDefaultPlatforms: e.target.value }));
                setHasChanges(true);
              }}
              placeholder="facebook,vg_native"
              className="mt-1"
              data-testid="input-campaign-default-platforms"
            />
            <p className="text-[10px] text-stone-400 mt-1">Kommaseparerte plattformer: facebook, vg_native, google_display, tiktok, instagram</p>
          </div>
        </div>
      </section>

      <section className="bg-white border border-stone-200 p-6 space-y-4" data-testid="section-drift-thresholds">
        <div className="flex items-center gap-2 mb-2">
          <AlertTriangle size={18} className="text-[#D4AF37]" />
          <h3 className="font-semibold text-sm uppercase tracking-wide text-stone-700">Drift-terskler</h3>
        </div>
        <p className="text-xs text-stone-500">
          {"Bestemmer når Drift-dashbordet markerer systemstatus som «Synk er forsinket» eller «Synkfeil». Endring slår igjennom umiddelbart uten ny utrulling."}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="driftStaleSyncHours">Forsinket synk-grense (timer)</Label>
            <Input
              id="driftStaleSyncHours"
              type="number"
              min={1}
              step={1}
              value={form.driftStaleSyncHours}
              onChange={e => updateField("driftStaleSyncHours", e.target.value)}
              placeholder="2"
              data-testid="input-drift-stale-sync-hours"
            />
            <p className="text-[10px] text-stone-400 mt-1">
              {"Status vises som «Synk er forsinket» når siste vellykkede synk er eldre enn dette antallet timer. Standard: 2 t."}
            </p>
          </div>
          <div>
            <Label htmlFor="driftFailureRateThreshold">Feilrate-grense (%)</Label>
            <Input
              id="driftFailureRateThreshold"
              type="number"
              min={1}
              max={100}
              step={1}
              value={form.driftFailureRateThreshold}
              onChange={e => updateField("driftFailureRateThreshold", e.target.value)}
              placeholder="20"
              data-testid="input-drift-failure-rate-threshold"
            />
            <p className="text-[10px] text-stone-400 mt-1">
              {"Status vises som «Synkfeil» når andelen feilede synker i tidsvinduet er minst denne prosenten. Standard: 20 %."}
            </p>
          </div>
        </div>
      </section>

      {hasChanges && (
        <div className="sticky bottom-4 flex justify-end">
          <Button
            onClick={handleSave}
            disabled={saveMutation.isPending}
            size="lg"
            className="gap-2"
            data-testid="button-save-site-settings-bottom"
          >
            {saveMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            {saveMutation.isPending ? "Lagrer..." : "Lagre endringer"}
          </Button>
        </div>
      )}
    </div>
  );
}
