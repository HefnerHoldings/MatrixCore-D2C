import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Edit, Trash2, Save, ExternalLink, CheckCircle, X, RefreshCw } from "lucide-react";
import { apiRequest, formatDateShort } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
interface Redirect {
  id: string;
  fromPath: string;
  toPath: string;
  statusCode: number;
  isActive: boolean;
  hitCount: number;
  lastHitAt: string | null;
  articleId: string | null;
  categoryId: string | null;
  createdBy: string | null;
  createdAt: string;
}

export function RedirectsTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingRedirect, setEditingRedirect] = useState<Redirect | null>(null);
  const [fromPath, setFromPath] = useState("");
  const [toPath, setToPath] = useState("");
  const [statusCode, setStatusCode] = useState(301);
  const [isActive, setIsActive] = useState(true);

  const { data: redirects = [], isLoading } = useQuery<Redirect[]>({
    queryKey: ["redirects"],
    queryFn: () => apiRequest<Redirect[]>("/api/redirects"),
  });

  const createMutation = useMutation({
    mutationFn: (data: { fromPath: string; toPath: string; statusCode: number; isActive: boolean }) =>
      apiRequest("/api/redirects", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["redirects"] });
      resetForm();
    },
    onError: (error: Error) => {
      toast({ title: "Feil", description: error.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Redirect> }) =>
      apiRequest(`/api/redirects/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["redirects"] });
      resetForm();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/redirects/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["redirects"] });
    },
  });

  const resetForm = () => {
    setFromPath("");
    setToPath("");
    setStatusCode(301);
    setIsActive(true);
    setShowCreateForm(false);
    setEditingRedirect(null);
  };

  const handleSubmit = () => {
    if (!fromPath || !toPath) {
      toast({ title: "Feil", description: t("redirectsTab:beggeUrlFeltMaaFylles"), variant: "destructive" });
      return;
    }

    const data = {
      fromPath: fromPath.startsWith("/") ? fromPath : `/${fromPath}`,
      toPath: toPath.startsWith("/") ? toPath : `/${toPath}`,
      statusCode,
      isActive,
    };

    if (editingRedirect) {
      updateMutation.mutate({ id: editingRedirect.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const startEditing = (redirect: Redirect) => {
    setEditingRedirect(redirect);
    setFromPath(redirect.fromPath);
    setToPath(redirect.toPath);
    setStatusCode(redirect.statusCode);
    setIsActive(redirect.isActive);
    setShowCreateForm(true);
  };

  const autoRedirects = redirects.filter(r => r.createdBy === "auto");
  const manualRedirects = redirects.filter(r => r.createdBy !== "auto");

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]">URL Redirects</h2>
          <p className="text-stone-500 text-sm mt-1">
            {t("redirectsTab:administrer301302RedirectsFor")}
          </p>
        </div>
        <Button
          onClick={() => {
            resetForm();
            setShowCreateForm(true);
          }}
          className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
          data-testid="button-new-redirect"
        >
          <Plus size={16} className="mr-2" />
          Ny redirect
        </Button>
      </div>

      {(showCreateForm || editingRedirect) && (
        <div className="bg-white border border-stone-200 p-6 mb-8">
          <h3 className="font-medium text-[#1C1C1C] mb-4">
            {editingRedirect ? t("redirectsTab:redigerRedirect") : "Opprett ny redirect"}
          </h3>
          
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Fra URL</label>
              <Input
                value={fromPath}
                onChange={(e) => setFromPath(e.target.value)}
                placeholder="/gammel-url"
                data-testid="input-redirect-from"
              />
              <p className="text-xs text-stone-500 mt-1">Gammel URL som skal videresendes</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Til URL</label>
              <Input
                value={toPath}
                onChange={(e) => setToPath(e.target.value)}
                placeholder="/ny-url"
                data-testid="input-redirect-to"
              />
              <p className="text-xs text-stone-500 mt-1">Ny URL brukeren sendes til</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Type</label>
              <Select value={statusCode.toString()} onValueChange={(v) => setStatusCode(parseInt(v))}>
                <SelectTrigger data-testid="select-redirect-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="301">301 - Permanent redirect</SelectItem>
                  <SelectItem value="302">302 - Midlertidig redirect</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-stone-500 mt-1">301 er anbefalt for SEO</p>
            </div>

            <div className="flex items-center gap-4 pt-6">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 rounded border-stone-300"
                />
                <span className="text-sm text-stone-700">Aktiv</span>
              </label>
            </div>
          </div>

          <div className="flex gap-3 mt-6">
            <Button
              onClick={handleSubmit}
              className="bg-[#D4AF37] hover:bg-[#C4A030] text-black"
              disabled={createMutation.isPending || updateMutation.isPending}
              data-testid="button-save-redirect"
            >
              <Save size={16} className="mr-2" />
              {editingRedirect ? "Oppdater" : "Opprett"}
            </Button>
            <Button variant="outline" onClick={resetForm}>
              {t("redirectsTab:avbryt")}
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-6">
        {autoRedirects.length > 0 && (
          <div className="bg-white border border-stone-200 p-6">
            <div className="flex items-center gap-2 mb-4">
              <RefreshCw size={18} className="text-[#D4AF37]" />
              <h3 className="font-medium text-[#1C1C1C]">Automatiske redirects</h3>
              <span className="text-xs bg-[#D4AF37]/10 text-[#D4AF37] px-2 py-0.5">
                {autoRedirects.length}
              </span>
            </div>
            <p className="text-sm text-stone-500 mb-4">
              {t("redirectsTab:opprettetAutomatiskNaarSlugEndres")}
            </p>
            
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200">
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Fra</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Til</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Type</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Treff</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Status</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Opprettet</th>
                    <th className="text-right py-3 px-2 font-medium text-stone-600">Handlinger</th>
                  </tr>
                </thead>
                <tbody>
                  {autoRedirects.map((redirect) => (
                    <tr key={redirect.id} className="border-b border-stone-100 hover:bg-stone-50">
                      <td className="py-3 px-2 font-mono text-xs">{redirect.fromPath}</td>
                      <td className="py-3 px-2 font-mono text-xs">{redirect.toPath}</td>
                      <td className="py-3 px-2">
                        <span className={`text-xs px-2 py-0.5 rounded ${redirect.statusCode === 301 ? 'bg-stone-100 text-stone-700' : 'bg-stone-100 text-stone-600'}`}>
                          {redirect.statusCode}
                        </span>
                      </td>
                      <td className="py-3 px-2">{redirect.hitCount}</td>
                      <td className="py-3 px-2">
                        {redirect.isActive ? (
                          <span className="text-[#D4AF37] flex items-center gap-1">
                            <CheckCircle size={14} /> Aktiv
                          </span>
                        ) : (
                          <span className="text-stone-500 flex items-center gap-1">
                            <X size={14} /> Inaktiv
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2 text-stone-500">{formatDateShort(redirect.createdAt)}</td>
                      <td className="py-3 px-2 text-right">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => startEditing(redirect)}
                            className="text-stone-500 hover:text-[#D4AF37]"
                            title={t("redirectsTab:rediger")}
                            data-testid={`button-edit-redirect-auto-${redirect.id}`}
                          >
                            <Edit size={16} />
                          </button>
                          <button
                            onClick={() => {
                              if (confirm("Vil du slette denne redirecten?")) {
                                deleteMutation.mutate(redirect.id);
                              }
                            }}
                            className="text-stone-500 hover:text-stone-500"
                            title={t("redirectsTab:slett")}
                            data-testid={`button-delete-redirect-auto-${redirect.id}`}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="bg-white border border-stone-200 p-6">
          <div className="flex items-center gap-2 mb-4">
            <ExternalLink size={18} className="text-stone-600" />
            <h3 className="font-medium text-[#1C1C1C]">Manuelle redirects</h3>
            <span className="text-xs bg-stone-100 text-stone-600 px-2 py-0.5">
              {manualRedirects.length}
            </span>
          </div>
          
          {isLoading ? (
            <div className="text-center py-8 text-stone-500">Laster...</div>
          ) : manualRedirects.length === 0 ? (
            <div className="text-center py-8 text-stone-500">
              <ExternalLink size={32} className="mx-auto mb-2 opacity-50" />
              <p>Ingen manuelle redirects opprettet</p>
              <p className="text-sm mt-1">{t("redirectsTab:klikkNyRedirectForAa")}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-200">
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Fra</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Til</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Type</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Treff</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Status</th>
                    <th className="text-left py-3 px-2 font-medium text-stone-600">Opprettet</th>
                    <th className="text-right py-3 px-2 font-medium text-stone-600">Handlinger</th>
                  </tr>
                </thead>
                <tbody>
                  {manualRedirects.map((redirect) => (
                    <tr key={redirect.id} className="border-b border-stone-100 hover:bg-stone-50">
                      <td className="py-3 px-2 font-mono text-xs">{redirect.fromPath}</td>
                      <td className="py-3 px-2 font-mono text-xs">{redirect.toPath}</td>
                      <td className="py-3 px-2">
                        <span className={`text-xs px-2 py-0.5 rounded ${redirect.statusCode === 301 ? 'bg-stone-100 text-stone-700' : 'bg-stone-100 text-stone-600'}`}>
                          {redirect.statusCode}
                        </span>
                      </td>
                      <td className="py-3 px-2">{redirect.hitCount}</td>
                      <td className="py-3 px-2">
                        {redirect.isActive ? (
                          <span className="text-[#D4AF37] flex items-center gap-1">
                            <CheckCircle size={14} /> Aktiv
                          </span>
                        ) : (
                          <span className="text-stone-500 flex items-center gap-1">
                            <X size={14} /> Inaktiv
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2 text-stone-500">{formatDateShort(redirect.createdAt)}</td>
                      <td className="py-3 px-2 text-right">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => startEditing(redirect)}
                            className="text-stone-500 hover:text-[#D4AF37]"
                            title={t("redirectsTab:rediger")}
                            data-testid={`button-edit-redirect-${redirect.id}`}
                          >
                            <Edit size={16} />
                          </button>
                          <button
                            onClick={() => {
                              if (confirm("Vil du slette denne redirecten?")) {
                                deleteMutation.mutate(redirect.id);
                              }
                            }}
                            className="text-stone-500 hover:text-stone-500"
                            title={t("redirectsTab:slett")}
                            data-testid={`button-delete-redirect-${redirect.id}`}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
