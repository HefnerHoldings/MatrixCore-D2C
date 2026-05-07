import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { apiRequest } from "@/lib/admin-utils";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import {
  Loader2,
  Copy,
  Check,
  Key,
  Webhook,
  Trash2,
  AlertCircle,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  WebhookKey,
  SyncLogEntry,
  PlatformConnection,
} from "./MarketingTab-types";
import { PlatformStatusSection, SetupGuideSection, SyncLogSection } from "./MarketingTab-helpers";

import { useTranslation } from "react-i18next";
export { DailySpendChart } from "./MarketingTab-helpers";

export function WebhookIntegrationPanel() {
  const [activeSection, setActiveSection] = useState<string>("status");
  const [showNewKeyForm, setShowNewKeyForm] = useState(false);
  const [newKeyLabel, setNewKeyLabel] = useState("");
  const [newKeyPlatform, setNewKeyPlatform] = useState("all");
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [expandedGuide, setExpandedGuide] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const webhookUrl = `${window.location.origin}/api/webhooks/ad-spend`;

  const { data: keys } = useQuery<WebhookKey[]>({
    queryKey: ["marketing-webhook-keys"],
    queryFn: () => apiRequest<WebhookKey[]>("/api/marketing/webhook-keys"),
  });

  const { data: connections } = useQuery<PlatformConnection[]>({
    queryKey: ["marketing-connections"],
    queryFn: () => apiRequest<PlatformConnection[]>("/api/marketing/connections"),
  });

  const { data: syncLogs } = useQuery<SyncLogEntry[]>({
    queryKey: ["marketing-webhook-log"],
    queryFn: () => apiRequest<SyncLogEntry[]>("/api/marketing/webhook-log"),
  });

  const createKeyMutation = useMutation({
    mutationFn: (data: { label: string; platform: string }) =>
      apiRequest<{ apiKey: string }>("/api/marketing/webhook-keys", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: (data: { apiKey: string }) => {
      setGeneratedKey(data.apiKey);
      setShowNewKeyForm(false);
      setNewKeyLabel("");
      queryClient.invalidateQueries({ queryKey: ["marketing-webhook-keys"] });
    },
  });

  const deleteKeyMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/marketing/webhook-keys/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["marketing-webhook-keys"] });
    },
  });

  const testMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/marketing/test-webhook", { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["marketing-webhook-log"] });
      queryClient.invalidateQueries({ queryKey: ["marketing-ad-spend"] });
    },
  });

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  };

  const activeKeys = keys?.filter(k => k.isActive) || [];

  const tabs = [
    { id: "status", label: "Plattformstatus" },
    { id: "keys", label: t("marketingTabSections:aPINoekler") },
    { id: "guide", label: "Oppsettguide" },
    { id: "log", label: "Sync-logg" },
  ];

  return (
    <div className="border border-stone-200 bg-white mb-6" data-testid="panel-webhook-integration">
      <div className="border-b border-stone-200 px-5 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Webhook size={16} className="text-[#D4AF37]" />
          <h3 className="text-sm font-semibold text-stone-900">Automatisk import via Make.com / Zapier</h3>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => testMutation.mutate()}
            disabled={testMutation.isPending}
            className="text-xs h-7 border-stone-300 text-stone-600"
            data-testid="button-test-webhook"
          >
            {testMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Zap className="w-3 h-3 mr-1" />}
            Test webhook
          </Button>
        </div>
      </div>

      <div className="flex border-b border-stone-200">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveSection(tab.id)}
            className={`px-4 py-2 text-xs font-medium border-b-2 transition-colors ${
              activeSection === tab.id
                ? "border-[#D4AF37] text-stone-900"
                : "border-transparent text-stone-500 hover:text-stone-700"
            }`}
            data-testid={`tab-integration-${tab.id}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="p-5">
        {activeSection === "status" && (
          <PlatformStatusSection connections={connections || []} />
        )}

        {activeSection === "keys" && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3 bg-stone-50 border border-stone-200">
              <div className="flex-1">
                <p className="text-xs text-stone-500 mb-0.5">Webhook-URL</p>
                <code className="text-xs text-stone-800 font-mono break-all">{webhookUrl}</code>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => copyToClipboard(webhookUrl, "url")}
                className="h-7 text-xs"
                data-testid="button-copy-webhook-url"
              >
                {copied === "url" ? <Check className="w-3 h-3 text-[#D4AF37]" /> : <Copy className="w-3 h-3" />}
              </Button>
            </div>

            {generatedKey && (
              <div className="p-3 bg-stone-50 border border-stone-200">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-stone-500 mt-0.5 flex-shrink-0" />
                  <div className="flex-1">
                    <p className="text-xs font-medium text-stone-700 mb-1">{t("marketingTabSections:nyApiNoekkelOpprettet")}</p>
                    <p className="text-[11px] text-stone-600 mb-2">{t("marketingTabSections:denneNoekkelenVisesKunN")}</p>
                    <div className="flex items-center gap-2 bg-white p-2 border border-stone-300">
                      <code className="text-xs font-mono text-stone-800 flex-1 break-all">{generatedKey}</code>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => copyToClipboard(generatedKey, "key")}
                        className="h-6 text-xs"
                        data-testid="button-copy-new-key"
                      >
                        {copied === "key" ? <Check className="w-3 h-3 text-[#D4AF37]" /> : <Copy className="w-3 h-3" />}
                      </Button>
                    </div>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setGeneratedKey(null)}
                  className="mt-2 text-xs text-stone-600"
                >
                  Lukk
                </Button>
              </div>
            )}

            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-stone-700">{t("marketingTabSections:aktiveApiNoekler")} ({activeKeys.length})</h4>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowNewKeyForm(!showNewKeyForm)}
                className="text-xs h-7 border-stone-300"
                data-testid="button-new-api-key"
              >
                <Key className="w-3 h-3 mr-1" />
                {t("marketingTabSections:nyNoekkel")}
              </Button>
            </div>

            {showNewKeyForm && (
              <div className="p-3 bg-stone-50 border border-stone-200 space-y-3">
                <div>
                  <label className="text-[11px] text-stone-500 block mb-1">Navn / beskrivelse</label>
                  <input
                    type="text"
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                    placeholder="F.eks. Make.com produksjon"
                    className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                    data-testid="input-key-label"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-stone-500 block mb-1">Plattform (valgfritt)</label>
                  <select
                    value={newKeyPlatform}
                    onChange={(e) => setNewKeyPlatform(e.target.value)}
                    className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5"
                    data-testid="select-key-platform"
                  >
                    <option value="all">Alle plattformer</option>
                    <option value="meta">Meta Ads</option>
                    <option value="google">Google Ads</option>
                    <option value="tiktok">TikTok Ads</option>
                    <option value="snapchat">Snapchat Ads</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => createKeyMutation.mutate({ label: newKeyLabel, platform: newKeyPlatform })}
                    disabled={!newKeyLabel.trim() || createKeyMutation.isPending}
                    className="text-xs bg-stone-900 text-white hover:bg-stone-800"
                    data-testid="button-create-key"
                  >
                    {createKeyMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null}
                    {t("marketingTabSections:opprett")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowNewKeyForm(false)}
                    className="text-xs"
                  >
                    {t("marketingTabSections:avbryt")}
                  </Button>
                </div>
              </div>
            )}

            {activeKeys.length === 0 && !showNewKeyForm && (
              <p className="text-xs text-stone-500 py-4 text-center">{t("marketingTabSections:ingenAktiveApiNoeklerOpprett")}</p>
            )}

            {activeKeys.map(k => (
              <div key={k.id} className="flex items-center gap-3 p-3 border border-stone-200 bg-white" data-testid={`row-key-${k.id}`}>
                <Key className="w-4 h-4 text-stone-500 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-stone-700">{k.label}</span>
                    <code className="text-[10px] text-stone-500 font-mono">{k.keyPrefix}</code>
                  </div>
                  <div className="flex items-center gap-3 mt-0.5 text-[10px] text-stone-500">
                    <span>{t("marketingTabSections:foresporsler", { count: k.requestCount })}</span>
                    {k.lastUsedAt && <span>Sist brukt: {format(new Date(k.lastUsedAt), "d. MMM HH:mm", { locale: nb })}</span>}
                    <span>Opprettet: {format(new Date(k.createdAt), "d. MMM yyyy", { locale: nb })}</span>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (confirm(t("marketingTabSections:deaktiverDenneApiNoekkelen"))) {
                      deleteKeyMutation.mutate(k.id);
                    }
                  }}
                  className="h-7 text-xs text-stone-500 hover:text-stone-600 hover:bg-stone-50"
                  data-testid={`button-delete-key-${k.id}`}
                >
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {activeSection === "guide" && (
          <SetupGuideSection
            webhookUrl={webhookUrl}
            expandedGuide={expandedGuide}
            setExpandedGuide={setExpandedGuide}
            copyToClipboard={copyToClipboard}
            copied={copied}
          />
        )}

        {activeSection === "log" && (
          <SyncLogSection logs={syncLogs || []} />
        )}
      </div>
    </div>
  );
}

export function AddSpendForm({ onSubmit, onCancel, isPending }: { onSubmit: (data: { platform: string; campaignName?: string; date: string; spend: number; impressions: number; clicks: number; conversions: number }) => void; onCancel: () => void; isPending: boolean }) {
  const [platform, setPlatform] = useState("meta");
  const [campaignName, setCampaignName] = useState("");
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [spend, setSpend] = useState("");
  const [impressions, setImpressions] = useState("");
  const [clicks, setClicks] = useState("");
  const [conversions, setConversions] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      platform,
      campaignName: campaignName || undefined,
      date,
      spend: Math.round(parseFloat(spend || "0") * 100),
      impressions: parseInt(impressions || "0"),
      clicks: parseInt(clicks || "0"),
      conversions: parseInt(conversions || "0"),
    });
  };

  return (
    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="border border-stone-200 bg-stone-50 p-4 mb-6" data-testid="form-add-spend">
      <form onSubmit={handleSubmit} className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Plattform</label>
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="select-platform">
            <option value="meta">Meta Ads</option>
            <option value="google">Google Ads</option>
            <option value="tiktok">TikTok Ads</option>
            <option value="snapchat">Snapchat Ads</option>
          </select>
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Kampanjenavn</label>
          <input type="text" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} placeholder="Valgfritt" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-campaign-name" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Dato</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-spend-date" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Kostnad (kr)</label>
          <input type="number" step="0.01" value={spend} onChange={(e) => setSpend(e.target.value)} placeholder="0.00" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-spend-amount" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Visninger</label>
          <input type="number" value={impressions} onChange={(e) => setImpressions(e.target.value)} placeholder="0" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-impressions" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Klikk</label>
          <input type="number" value={clicks} onChange={(e) => setClicks(e.target.value)} placeholder="0" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-clicks" />
        </div>
        <div>
          <label className="text-[11px] text-stone-500 block mb-1">Konverteringer</label>
          <input type="number" value={conversions} onChange={(e) => setConversions(e.target.value)} placeholder="0" className="w-full text-xs border border-stone-200 bg-white px-2 py-1.5" data-testid="input-conversions" />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" size="sm" disabled={isPending} className="text-xs bg-stone-900 text-white hover:bg-stone-800" data-testid="button-submit-spend">
            {isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null}
            {t("marketingTabSections:lagre")}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} className="text-xs" data-testid="button-cancel-spend">
            {t("marketingTabSections:avbryt")}
          </Button>
        </div>
      </form>
    </motion.div>
  );
}
