import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/admin-utils";
import { defaultSiteSettings, type SiteSettings } from "@shared/theme-config";
import { Save, Globe, Mail, Phone, MapPin, Share2, Search, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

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
          <p className="text-sm text-stone-500 mt-1">Administrer nettstedets identitet, kontaktinfo, sosiale medier og SEO-standarder.</p>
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
            placeholder="Solbrun sommerglød – innenfra"
            data-testid="input-tagline"
          />
        </div>
        <div>
          <Label htmlFor="logoUrl">Logo URL</Label>
          <Input
            id="logoUrl"
            value={form.logoUrl || ""}
            onChange={e => updateField("logoUrl", e.target.value || null)}
            placeholder="https://example.com/logo.png"
            data-testid="input-logo-url"
          />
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
            placeholder="Bjørumsvegen 15"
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
          <Label htmlFor="seoDefaultKeywords">Standard nøkkelord</Label>
          <Input
            id="seoDefaultKeywords"
            value={form.seoDefaultKeywords}
            onChange={e => updateField("seoDefaultKeywords", e.target.value)}
            placeholder="betakaroten, kosttilskudd..."
            data-testid="input-seo-default-keywords"
          />
        </div>
        <div>
          <Label htmlFor="seoOgImage">Standard OG-bilde URL</Label>
          <Input
            id="seoOgImage"
            value={form.seoOgImage || ""}
            onChange={e => updateField("seoOgImage", e.target.value || null)}
            placeholder="/og-image.png"
            data-testid="input-seo-og-image"
          />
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
