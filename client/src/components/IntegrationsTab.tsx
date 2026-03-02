import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { 
  Key, 
  Webhook, 
  Plus, 
  Trash2, 
  Copy, 
  Eye, 
  EyeOff,
  Check,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Clock,
  Globe,
  Activity,
  Zap,
  Server,
  CheckCircle,
  XCircle,
  Send,
  BookOpen,
  Terminal,
  ArrowRight,
  Link2,
  Settings2,
  Shield,
  BarChart3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface ApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  permissions: string[];
  rateLimit: number;
  isActive: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

interface WebhookItem {
  id: string;
  name: string;
  url: string;
  events: string[];
  isActive: boolean;
  lastTriggeredAt: string | null;
  failureCount: number;
  createdAt: string;
}

interface ServiceStatus {
  name: string;
  key: string;
  configured: boolean;
  description: string;
}

interface IntegrationStatus {
  domain: string;
  siteUrl: string;
  services: ServiceStatus[];
  activeCount: number;
  totalCount: number;
}

const AVAILABLE_PERMISSIONS = [
  { value: "*", label: "Full tilgang" },
  { value: "analytics:read", label: "Les analytikk" },
  { value: "orders:read", label: "Les ordrer" },
  { value: "orders:write", label: "Skriv ordrer" },
  { value: "content:read", label: "Les innhold" },
  { value: "content:write", label: "Skriv innhold" },
  { value: "contacts:read", label: "Les kontakter" },
  { value: "contacts:write", label: "Skriv kontakter" },
  { value: "settings:read", label: "Les innstillinger" },
  { value: "settings:write", label: "Skriv innstillinger" },
];

const WEBHOOK_EVENTS = [
  { value: "order.created", label: "Ordre opprettet" },
  { value: "order.updated", label: "Ordre oppdatert" },
  { value: "order.completed", label: "Ordre fullført" },
  { value: "article.created", label: "Artikkel opprettet" },
  { value: "article.updated", label: "Artikkel oppdatert" },
  { value: "article.published", label: "Artikkel publisert" },
  { value: "article.deleted", label: "Artikkel slettet" },
  { value: "subscriber.created", label: "Abonnent opprettet" },
  { value: "subscriber.unsubscribed", label: "Abonnent avmeldt" },
];

const MATRIXCORE_CAPABILITIES = [
  { name: "Innholdsproduksjon", description: "AI-drevet artikkelgenerering med SEO-optimalisering", icon: Zap },
  { name: "Søkeordsporing", description: "Daglig rangering og posisjonssporing via DataForSEO", icon: BarChart3 },
  { name: "Auto-tuning", description: "Selvjusterende innholdsstrategi basert på resultater", icon: Settings2 },
  { name: "E-post & Nyhetsbrev", description: "Automatiske kampanjer og abonnent-håndtering", icon: Send },
  { name: "Svindeldeteksjon", description: "Sanntids ordreanalyse og risikovurdering", icon: Shield },
  { name: "Konverteringsoptimalisering", description: "A/B-testing og besøkerprofilering", icon: Activity },
];

type SectionKey = "overview" | "api-keys" | "webhooks" | "matrixcore";

export function IntegrationsTab() {
  const queryClient = useQueryClient();
  const [activeSection, setActiveSection] = useState<SectionKey>("overview");
  const [showNewKeyDialog, setShowNewKeyDialog] = useState(false);
  const [showNewWebhookDialog, setShowNewWebhookDialog] = useState(false);
  const [newKeySecret, setNewKeySecret] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  
  const [newKeyForm, setNewKeyForm] = useState({
    name: "",
    permissions: ["*"] as string[],
    rateLimit: 1000,
  });
  
  const [newWebhookForm, setNewWebhookForm] = useState({
    name: "",
    url: "",
    events: [] as string[],
  });

  const { data: integrationStatus } = useQuery<IntegrationStatus>({
    queryKey: ["/api/admin/integration-status"],
    queryFn: async () => {
      const res = await fetch("/api/admin/integration-status", { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const { data: apiKeys = [], isLoading: loadingKeys } = useQuery<ApiKey[]>({
    queryKey: ["/api/admin/api-keys"],
    queryFn: async () => {
      const res = await fetch("/api/admin/api-keys", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch API keys");
      return res.json();
    },
  });

  const { data: webhooks = [], isLoading: loadingWebhooks } = useQuery<WebhookItem[]>({
    queryKey: ["/api/admin/webhooks"],
    queryFn: async () => {
      const res = await fetch("/api/admin/webhooks", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch webhooks");
      return res.json();
    },
  });

  const createApiKey = useMutation({
    mutationFn: async (data: typeof newKeyForm) => {
      const res = await fetch("/api/admin/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error("Failed to create API key");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/api-keys"] });
      setNewKeySecret(data.key);
      setNewKeyForm({ name: "", permissions: ["*"], rateLimit: 1000 });
    },
  });

  const deleteApiKey = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/api-keys/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to delete API key");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/api-keys"] });
    },
  });

  const createWebhook = useMutation({
    mutationFn: async (data: typeof newWebhookForm) => {
      const res = await fetch("/api/admin/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error("Failed to create webhook");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/webhooks"] });
      setShowNewWebhookDialog(false);
      setNewWebhookForm({ name: "", url: "", events: [] });
    },
  });

  const deleteWebhook = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/webhooks/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to delete webhook");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/webhooks"] });
    },
  });

  const testWebhook = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/webhooks/${id}/test`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Test failed");
      return res.json();
    },
  });

  const copyToClipboard = async (text: string, type: "key" | "curl" = "key") => {
    await navigator.clipboard.writeText(text);
    if (type === "key") {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } else {
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 2000);
    }
  };

  const togglePermission = (permission: string) => {
    setNewKeyForm(prev => ({
      ...prev,
      permissions: prev.permissions.includes(permission)
        ? prev.permissions.filter(p => p !== permission)
        : [...prev.permissions, permission]
    }));
  };

  const toggleWebhookEvent = (event: string) => {
    setNewWebhookForm(prev => ({
      ...prev,
      events: prev.events.includes(event)
        ? prev.events.filter(e => e !== event)
        : [...prev.events, event]
    }));
  };

  const activeIntegrations = integrationStatus?.activeCount ?? 0;
  const activeWebhooks = webhooks.filter((w: WebhookItem) => w.isActive).length;
  const totalFailures = webhooks.reduce((sum: number, w: WebhookItem) => sum + w.failureCount, 0);
  const failureRate = webhooks.length > 0 ? Math.round((totalFailures / Math.max(webhooks.length, 1)) * 100) / 100 : 0;

  const baseUrl = integrationStatus?.siteUrl || "https://betakaroten.pro";
  const curlExample = `curl -X GET "${baseUrl}/api/v1/articles" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json"`;

  const sections: { key: SectionKey; label: string; icon: React.ElementType }[] = [
    { key: "overview", label: "Oversikt", icon: Globe },
    { key: "api-keys", label: "API-nøkler", icon: Key },
    { key: "webhooks", label: "Webhooks", icon: Webhook },
    { key: "matrixcore", label: "MatrixCORE", icon: Zap },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} data-testid="integrations-tab">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-integrations-title">Integrasjoner</h2>
          <p className="text-sm text-gray-500 mt-1">MatrixCORE-hub — tilkoblinger, API og webhooks</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/admin/integration-status"] })}
          data-testid="button-refresh-status"
        >
          <RefreshCw className="w-4 h-4 mr-2" />
          Oppdater
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-xl border p-4" data-testid="kpi-active-integrations">
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-1">
            <Link2 className="w-4 h-4" />
            Aktive integrasjoner
          </div>
          <div className="text-2xl font-bold text-[#1C1C1C]">
            {activeIntegrations}
            <span className="text-sm font-normal text-gray-400 ml-1">/ {integrationStatus?.totalCount ?? 0}</span>
          </div>
        </div>
        <div className="bg-white rounded-xl border p-4" data-testid="kpi-api-calls">
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-1">
            <Activity className="w-4 h-4" />
            API-kall (24t)
          </div>
          <div className="text-2xl font-bold text-[#1C1C1C]">
            {apiKeys.length > 0 ? "—" : "0"}
          </div>
        </div>
        <div className="bg-white rounded-xl border p-4" data-testid="kpi-active-webhooks">
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-1">
            <Webhook className="w-4 h-4" />
            Aktive webhooks
          </div>
          <div className="text-2xl font-bold text-[#1C1C1C]">{activeWebhooks}</div>
        </div>
        <div className="bg-white rounded-xl border p-4" data-testid="kpi-failure-rate">
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-1">
            <AlertTriangle className="w-4 h-4" />
            Leveringsfeil
          </div>
          <div className={`text-2xl font-bold ${totalFailures > 0 ? "text-red-600" : "text-green-600"}`}>
            {totalFailures}
          </div>
        </div>
      </div>

      <div className="flex gap-2 mb-6 border-b pb-3 overflow-x-auto">
        {sections.map(sec => (
          <Button
            key={sec.key}
            variant={activeSection === sec.key ? "default" : "ghost"}
            onClick={() => setActiveSection(sec.key)}
            className={activeSection === sec.key ? "bg-[#D4AF37] hover:bg-[#B4941F]" : ""}
            data-testid={`button-section-${sec.key}`}
          >
            <sec.icon className="w-4 h-4 mr-2" />
            {sec.label}
          </Button>
        ))}
      </div>

      {activeSection === "overview" && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border p-5">
            <h3 className="font-semibold text-lg mb-1" data-testid="text-domain-heading">Domene</h3>
            <div className="flex items-center gap-3 mt-3">
              <Globe className="w-5 h-5 text-[#D4AF37]" />
              <div>
                <p className="font-mono text-sm" data-testid="text-domain-value">{integrationStatus?.domain || "—"}</p>
                <p className="text-xs text-gray-500">{integrationStatus?.siteUrl || "—"}</p>
              </div>
              <span className="ml-auto text-xs px-2 py-1 rounded-full bg-green-100 text-green-700">Aktiv</span>
            </div>
          </div>

          <div>
            <h3 className="font-semibold text-lg mb-3" data-testid="text-services-heading">Tjenester</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(integrationStatus?.services || []).map((service: ServiceStatus) => (
                <div
                  key={service.key}
                  className="bg-white rounded-xl border p-4 flex items-start gap-3"
                  data-testid={`card-service-${service.key}`}
                >
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${service.configured ? "bg-green-50" : "bg-gray-50"}`}>
                    {service.configured ? (
                      <CheckCircle className="w-5 h-5 text-green-600" />
                    ) : (
                      <XCircle className="w-5 h-5 text-gray-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-sm">{service.name}</p>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${
                        service.configured ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"
                      }`}>
                        {service.configured ? "Tilkoblet" : "Ikke konfigurert"}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">{service.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeSection === "api-keys" && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border p-5">
            <h3 className="font-semibold text-sm mb-2">Base-URL</h3>
            <div className="flex items-center gap-2">
              <code className="bg-gray-100 px-3 py-1.5 rounded text-sm font-mono flex-1" data-testid="text-base-url">
                {baseUrl}/api/v1
              </code>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => copyToClipboard(`${baseUrl}/api/v1`, "curl")}
                data-testid="button-copy-base-url"
              >
                <Copy className="w-4 h-4" />
              </Button>
            </div>

            <h3 className="font-semibold text-sm mt-4 mb-2">cURL-eksempel</h3>
            <div className="relative">
              <pre className="bg-gray-900 text-green-400 text-xs rounded-lg p-4 overflow-x-auto" data-testid="text-curl-example">
                {curlExample}
              </pre>
              <Button
                variant="ghost"
                size="sm"
                className="absolute top-2 right-2 text-gray-400 hover:text-white"
                onClick={() => copyToClipboard(curlExample, "curl")}
                data-testid="button-copy-curl"
              >
                {copiedCurl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              </Button>
            </div>
          </div>

          <div className="flex justify-between items-center">
            <h3 className="font-semibold text-lg">API-nøkler</h3>
            <Dialog open={showNewKeyDialog} onOpenChange={setShowNewKeyDialog}>
              <DialogTrigger asChild>
                <Button className="bg-[#D4AF37] hover:bg-[#B4941F]" data-testid="button-new-api-key">
                  <Plus className="w-4 h-4 mr-2" />
                  Ny API-nøkkel
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle>Opprett ny API-nøkkel</DialogTitle>
                </DialogHeader>
                {newKeySecret ? (
                  <div className="space-y-4">
                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5" />
                        <div>
                          <p className="font-medium text-amber-800">Viktig!</p>
                          <p className="text-sm text-amber-700">
                            Kopier nøkkelen nå. Den vil ikke vises igjen.
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="bg-gray-100 rounded-lg p-3 font-mono text-sm break-all">
                      {newKeySecret}
                    </div>
                    <Button
                      onClick={() => copyToClipboard(newKeySecret)}
                      className="w-full"
                      variant="outline"
                    >
                      {copiedKey ? (
                        <><Check className="w-4 h-4 mr-2" />Kopiert!</>
                      ) : (
                        <><Copy className="w-4 h-4 mr-2" />Kopier nøkkel</>
                      )}
                    </Button>
                    <Button
                      onClick={() => { setNewKeySecret(null); setShowNewKeyDialog(false); }}
                      className="w-full bg-[#D4AF37] hover:bg-[#B4941F]"
                    >
                      Ferdig
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label className="text-sm font-medium">Navn</label>
                      <Input
                        value={newKeyForm.name}
                        onChange={(e) => setNewKeyForm(prev => ({ ...prev, name: e.target.value }))}
                        data-testid="input-api-key-name"
                        placeholder="Min integrasjon"
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium mb-2 block">Tillatelser</label>
                      <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                        {AVAILABLE_PERMISSIONS.map(perm => (
                          <label
                            key={perm.value}
                            className="flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-gray-50"
                          >
                            <input
                              type="checkbox"
                              checked={newKeyForm.permissions.includes(perm.value)}
                              onChange={() => togglePermission(perm.value)}
                              className="rounded"
                            />
                            <span className="text-sm">{perm.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="text-sm font-medium">Rate limit (per time)</label>
                      <Input
                        type="number"
                        value={newKeyForm.rateLimit}
                        onChange={(e) => setNewKeyForm(prev => ({ ...prev, rateLimit: parseInt(e.target.value) || 1000 }))}
                      />
                    </div>
                    <Button
                      onClick={() => createApiKey.mutate(newKeyForm)}
                      disabled={!newKeyForm.name || createApiKey.isPending}
                      className="w-full bg-[#D4AF37] hover:bg-[#B4941F]"
                      data-testid="button-create-api-key"
                    >
                      {createApiKey.isPending ? "Oppretter..." : "Opprett nøkkel"}
                    </Button>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          </div>

          {loadingKeys ? (
            <div className="text-center py-8 text-gray-500">Laster...</div>
          ) : apiKeys.length === 0 ? (
            <div className="text-center py-12 bg-gray-50 rounded-xl">
              <Key className="w-12 h-12 mx-auto text-gray-400 mb-4" />
              <p className="text-gray-500">Ingen API-nøkler ennå</p>
              <p className="text-sm text-gray-400 mt-1">Opprett din første nøkkel for å komme i gang</p>
            </div>
          ) : (
            <div className="space-y-3">
              {apiKeys.map((key: ApiKey) => (
                <div
                  key={key.id}
                  className="bg-white rounded-xl border p-4 flex items-center justify-between"
                  data-testid={`card-api-key-${key.id}`}
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-medium">{key.name}</h3>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${
                        key.isActive ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"
                      }`}>
                        {key.isActive ? "Aktiv" : "Inaktiv"}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 mt-1 text-sm text-gray-500">
                      <span className="font-mono bg-gray-100 px-2 py-0.5 rounded">
                        {key.keyPrefix}...
                      </span>
                      <span>{key.permissions.join(", ")}</span>
                      {key.lastUsedAt && (
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          Sist brukt: {new Date(key.lastUsedAt).toLocaleDateString("nb-NO")}
                        </span>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      if (confirm("Er du sikker på at du vil slette denne nøkkelen?")) {
                        deleteApiKey.mutate(key.id);
                      }
                    }}
                    className="text-red-500 hover:text-red-700 hover:bg-red-50"
                    data-testid={`button-delete-api-key-${key.id}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeSection === "webhooks" && (
        <div className="space-y-6">
          <div className="flex justify-between items-center">
            <h3 className="font-semibold text-lg">Webhooks</h3>
            <Dialog open={showNewWebhookDialog} onOpenChange={setShowNewWebhookDialog}>
              <DialogTrigger asChild>
                <Button className="bg-[#D4AF37] hover:bg-[#B4941F]" data-testid="button-new-webhook">
                  <Plus className="w-4 h-4 mr-2" />
                  Ny webhook
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle>Opprett ny webhook</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div>
                    <label className="text-sm font-medium">Navn</label>
                    <Input
                      value={newWebhookForm.name}
                      onChange={(e) => setNewWebhookForm(prev => ({ ...prev, name: e.target.value }))}
                      placeholder="Min webhook"
                      data-testid="input-webhook-name"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">URL</label>
                    <Input
                      value={newWebhookForm.url}
                      onChange={(e) => setNewWebhookForm(prev => ({ ...prev, url: e.target.value }))}
                      placeholder="https://example.com/webhook"
                      data-testid="input-webhook-url"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium mb-2 block">Hendelser</label>
                    <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto">
                      {WEBHOOK_EVENTS.map(event => (
                        <label
                          key={event.value}
                          className="flex items-center gap-2 p-2 border rounded cursor-pointer hover:bg-gray-50"
                        >
                          <input
                            type="checkbox"
                            checked={newWebhookForm.events.includes(event.value)}
                            onChange={() => toggleWebhookEvent(event.value)}
                            className="rounded"
                          />
                          <span className="text-sm">{event.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <Button
                    onClick={() => createWebhook.mutate(newWebhookForm)}
                    disabled={!newWebhookForm.name || !newWebhookForm.url || newWebhookForm.events.length === 0 || createWebhook.isPending}
                    className="w-full bg-[#D4AF37] hover:bg-[#B4941F]"
                    data-testid="button-create-webhook"
                  >
                    {createWebhook.isPending ? "Oppretter..." : "Opprett webhook"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          {loadingWebhooks ? (
            <div className="text-center py-8 text-gray-500">Laster...</div>
          ) : webhooks.length === 0 ? (
            <div className="text-center py-12 bg-gray-50 rounded-xl">
              <Webhook className="w-12 h-12 mx-auto text-gray-400 mb-4" />
              <p className="text-gray-500">Ingen webhooks ennå</p>
              <p className="text-sm text-gray-400 mt-1">Opprett en webhook for å motta sanntidsvarsler</p>
            </div>
          ) : (
            <div className="space-y-3">
              {webhooks.map((webhook: WebhookItem) => (
                <div
                  key={webhook.id}
                  className="bg-white rounded-xl border p-4"
                  data-testid={`card-webhook-${webhook.id}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-medium">{webhook.name}</h3>
                        <span className={`text-xs px-2 py-0.5 rounded-full ${
                          webhook.isActive ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"
                        }`}>
                          {webhook.isActive ? "Aktiv" : "Inaktiv"}
                        </span>
                        {webhook.failureCount > 0 && (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                            {webhook.failureCount} feil
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-gray-500 font-mono mt-1">{webhook.url}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => testWebhook.mutate(webhook.id)}
                        disabled={testWebhook.isPending}
                        className="text-blue-600 hover:text-blue-800 hover:bg-blue-50"
                        data-testid={`button-test-webhook-${webhook.id}`}
                      >
                        <Send className="w-3.5 h-3.5 mr-1" />
                        Test
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          if (confirm("Er du sikker på at du vil slette denne webhooken?")) {
                            deleteWebhook.mutate(webhook.id);
                          }
                        }}
                        className="text-red-500 hover:text-red-700 hover:bg-red-50"
                        data-testid={`button-delete-webhook-${webhook.id}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-3">
                    {webhook.events.map((event: string) => (
                      <span
                        key={event}
                        className="text-xs bg-gray-100 text-gray-600 px-2 py-1 rounded"
                      >
                        {event}
                      </span>
                    ))}
                  </div>
                  {webhook.lastTriggeredAt && (
                    <p className="text-xs text-gray-500 mt-2 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Sist utløst: {new Date(webhook.lastTriggeredAt).toLocaleString("nb-NO")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeSection === "matrixcore" && (
        <div className="space-y-6">
          <div className="bg-gradient-to-r from-[#1C1C1C] to-[#2C2C2C] rounded-xl p-6 text-white">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-lg bg-[#D4AF37]/20 flex items-center justify-center">
                <Zap className="w-5 h-5 text-[#D4AF37]" />
              </div>
              <div>
                <h3 className="font-semibold text-lg" data-testid="text-matrixcore-heading">MatrixCORE</h3>
                <p className="text-sm text-gray-400">Intelligent innholdsplattform</p>
              </div>
            </div>
            <p className="text-sm text-gray-300 mt-3">
              MatrixCORE driver automatisert innholdsproduksjon, SEO-optimalisering, søkeordsporing og konverteringsanalyse. Alle moduler jobber sammen for å maksimere organisk vekst.
            </p>
          </div>

          <div>
            <h3 className="font-semibold text-lg mb-3" data-testid="text-capabilities-heading">Kapabiliteter</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {MATRIXCORE_CAPABILITIES.map(cap => (
                <div key={cap.name} className="bg-white rounded-xl border p-4" data-testid={`card-capability-${cap.name}`}>
                  <div className="flex items-center gap-3 mb-2">
                    <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/10 flex items-center justify-center">
                      <cap.icon className="w-4 h-4 text-[#D4AF37]" />
                    </div>
                    <p className="font-medium text-sm">{cap.name}</p>
                  </div>
                  <p className="text-xs text-gray-500">{cap.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border p-5">
            <h3 className="font-semibold text-lg mb-3" data-testid="text-docs-heading">Dokumentasjon</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <a
                href="/docs/api/README.md"
                target="_blank"
                className="flex items-center gap-3 p-3 border rounded-lg hover:bg-gray-50 transition-colors"
                data-testid="link-api-docs"
              >
                <BookOpen className="w-5 h-5 text-[#D4AF37]" />
                <div>
                  <p className="font-medium text-sm">API-referanse</p>
                  <p className="text-xs text-gray-500">REST API dokumentasjon</p>
                </div>
                <ExternalLink className="w-4 h-4 ml-auto text-gray-400" />
              </a>
              <a
                href="/docs/api/openapi.yaml"
                target="_blank"
                className="flex items-center gap-3 p-3 border rounded-lg hover:bg-gray-50 transition-colors"
                data-testid="link-openapi"
              >
                <Terminal className="w-5 h-5 text-[#D4AF37]" />
                <div>
                  <p className="font-medium text-sm">OpenAPI-spec</p>
                  <p className="text-xs text-gray-500">YAML-spesifikasjon</p>
                </div>
                <ExternalLink className="w-4 h-4 ml-auto text-gray-400" />
              </a>
              <a
                href="/docs/api/MATRIX-INTEGRATION.md"
                target="_blank"
                className="flex items-center gap-3 p-3 border rounded-lg hover:bg-gray-50 transition-colors"
                data-testid="link-matrix-integration"
              >
                <Server className="w-5 h-5 text-[#D4AF37]" />
                <div>
                  <p className="font-medium text-sm">Integrasjonsguide</p>
                  <p className="text-xs text-gray-500">Kom i gang med MatrixCORE</p>
                </div>
                <ExternalLink className="w-4 h-4 ml-auto text-gray-400" />
              </a>
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-blue-100 flex items-center justify-center mt-0.5">
                <ArrowRight className="w-4 h-4 text-blue-600" />
              </div>
              <div>
                <h4 className="font-medium text-blue-800">Kom i gang</h4>
                <p className="text-sm text-blue-700 mt-1">
                  Opprett en API-nøkkel under «API-nøkler»-fanen, konfigurer webhooks for sanntidsvarsler, og koble til MatrixCORE for automatisert innholdsproduksjon.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 border-blue-300 text-blue-700 hover:bg-blue-100"
                  onClick={() => setActiveSection("api-keys")}
                  data-testid="button-goto-api-keys"
                >
                  Gå til API-nøkler
                  <ArrowRight className="w-3 h-3 ml-2" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
