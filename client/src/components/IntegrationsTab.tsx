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
  Clock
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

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

interface Webhook {
  id: string;
  name: string;
  url: string;
  events: string[];
  isActive: boolean;
  lastTriggeredAt: string | null;
  failureCount: number;
  createdAt: string;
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

export function IntegrationsTab() {
  const queryClient = useQueryClient();
  const [activeSection, setActiveSection] = useState<"api-keys" | "webhooks">("api-keys");
  const [showNewKeyDialog, setShowNewKeyDialog] = useState(false);
  const [showNewWebhookDialog, setShowNewWebhookDialog] = useState(false);
  const [newKeySecret, setNewKeySecret] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  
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

  const { data: apiKeys = [], isLoading: loadingKeys } = useQuery({
    queryKey: ["/api/admin/api-keys"],
    queryFn: async () => {
      const res = await fetch("/api/admin/api-keys", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch API keys");
      return res.json();
    },
  });

  const { data: webhooks = [], isLoading: loadingWebhooks } = useQuery({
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

  const copyToClipboard = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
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

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="flex items-center justify-between mb-8">
        <h2 className="text-2xl font-serif text-[#1C1C1C]">Integrasjoner</h2>
        <div className="flex gap-2">
          <Button
            variant={activeSection === "api-keys" ? "default" : "outline"}
            onClick={() => setActiveSection("api-keys")}
            className={activeSection === "api-keys" ? "bg-[#D4AF37] hover:bg-[#B4941F]" : ""}
            data-testid="button-tab-api-keys"
          >
            <Key className="w-4 h-4 mr-2" />
            API-nøkler
          </Button>
          <Button
            variant={activeSection === "webhooks" ? "default" : "outline"}
            onClick={() => setActiveSection("webhooks")}
            className={activeSection === "webhooks" ? "bg-[#D4AF37] hover:bg-[#B4941F]" : ""}
            data-testid="button-tab-webhooks"
          >
            <Webhook className="w-4 h-4 mr-2" />
            Webhooks
          </Button>
        </div>
      </div>

      {activeSection === "api-keys" && (
        <div className="space-y-6">
          <div className="flex justify-between items-center">
            <p className="text-gray-600">
              Administrer API-nøkler for ekstern tilgang til plattformen.
            </p>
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
                        <>
                          <Check className="w-4 h-4 mr-2" />
                          Kopiert!
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4 mr-2" />
                          Kopier nøkkel
                        </>
                      )}
                    </Button>
                    <Button
                      onClick={() => {
                        setNewKeySecret(null);
                        setShowNewKeyDialog(false);
                      }}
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
            <div className="space-y-4">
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

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mt-8">
            <h4 className="font-medium text-blue-800 mb-2">API-dokumentasjon</h4>
            <p className="text-sm text-blue-700 mb-3">
              Se vår fullstendige API-dokumentasjon for å komme i gang med integrasjonen.
            </p>
            <a
              href="/docs/api/README.md"
              target="_blank"
              className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"
            >
              Åpne dokumentasjon
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}

      {activeSection === "webhooks" && (
        <div className="space-y-6">
          <div className="flex justify-between items-center">
            <p className="text-gray-600">
              Motta sanntidsvarsler når hendelser skjer på plattformen.
            </p>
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
            <div className="space-y-4">
              {webhooks.map((webhook: Webhook) => (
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
                    <p className="text-xs text-gray-400 mt-2 flex items-center gap-1">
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
    </motion.div>
  );
}
