import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Handshake, Plus, Edit2, Trash2, Check, X, ExternalLink, Copy } from "lucide-react";

import { useTranslation } from "react-i18next";
interface Partner {
  id: string;
  name: string;
  email: string;
  utmSources: string[];
  campaignIds: string[];
  isActive: boolean;
  frontId: string | null;
  createdAt: string;
}

interface FrontOption {
  id: string;
  slug: string;
  name: string;
  isActive: boolean;
}

interface PartnerForm {
  name: string;
  email: string;
  password: string;
  utmSources: string;
  isActive: boolean;
  frontId: string;
}

export function PartnereTab() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PartnerForm>({
    name: "", email: "", password: "", utmSources: "", isActive: true, frontId: "",
  });
  const [error, setError] = useState("");

  const { data: partnerList = [], isLoading } = useQuery<Partner[]>({
    queryKey: ["admin-partners"],
    queryFn: async () => {
      const res = await fetch("/api/admin/partners");
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });

  const { data: frontList = [] } = useQuery<FrontOption[]>({
    queryKey: ["admin-fronts"],
    queryFn: async () => {
      const res = await fetch("/api/admin/fronts");
      if (!res.ok) throw new Error("Feil");
      return res.json();
    },
  });
  const activeFronts = frontList.filter(f => f.isActive);
  const frontById = new Map(frontList.map(f => [f.id, f]));

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/admin/partners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Kunne ikke opprette");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-partners"] });
      resetForm();
    },
    onError: (err: Error) => setError(err.message),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await fetch(`/api/admin/partners/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Kunne ikke oppdatere");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-partners"] });
      resetForm();
    },
    onError: (err: Error) => setError(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/partners/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Kunne ikke slette");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-partners"] });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const res = await fetch(`/api/admin/partners/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      if (!res.ok) throw new Error("Kunne ikke oppdatere");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-partners"] });
    },
  });

  function resetForm() {
    setShowForm(false);
    setEditingId(null);
    setForm({ name: "", email: "", password: "", utmSources: "", isActive: true, frontId: "" });
    setError("");
  }

  function startEdit(p: Partner) {
    setEditingId(p.id);
    setForm({
      name: p.name,
      email: p.email,
      password: "",
      utmSources: (p.utmSources || []).join(", "),
      isActive: p.isActive,
      frontId: p.frontId ?? "",
    });
    setShowForm(true);
    setError("");
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const utmSources = form.utmSources
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    const frontId = form.frontId ? form.frontId : null;

    if (editingId) {
      const data: any = {
        name: form.name,
        email: form.email,
        utmSources,
        isActive: form.isActive,
        frontId,
      };
      if (form.password) data.password = form.password;
      updateMutation.mutate({ id: editingId, data });
    } else {
      createMutation.mutate({
        name: form.name,
        email: form.email,
        password: form.password,
        utmSources,
        isActive: form.isActive,
        frontId,
      });
    }
  }

  const baseUrl = window.location.origin;

  return (
    <div className="space-y-4" data-testid="panel-partnere">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Handshake size={18} className="text-[#D4AF37]" />
          <h2 className="text-sm font-bold text-stone-800">Samarbeidspartnere</h2>
          <span className="text-[10px] bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded">
            {partnerList.length} partnere
          </span>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/partner"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-[10px] text-stone-400 hover:text-stone-600"
            data-testid="link-partner-dashboard"
          >
            <ExternalLink size={10} />
            Se dashboard
          </a>
          <button
            onClick={() => { resetForm(); setShowForm(true); }}
            className="flex items-center gap-1 text-xs bg-[#D4AF37] hover:bg-[#C4A030] text-black px-3 py-1.5 rounded font-medium"
            data-testid="button-add-partner"
          >
            <Plus size={14} />
            Ny partner
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-stone-200 rounded-none p-4 space-y-3"
          data-testid="form-partner"
        >
          <h3 className="text-xs font-bold text-stone-700">
            {editingId ? t("partnereTab:redigerPartner") : "Opprett ny partner"}
          </h3>

          {error && (
            <div className="bg-stone-50 border border-stone-200 text-stone-500 text-xs rounded px-3 py-2" data-testid="text-form-error">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-medium text-stone-500 mb-1">Navn</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
                className="w-full border border-stone-200 rounded px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]"
                placeholder="VG Native"
                required
                data-testid="input-partner-name"
              />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-stone-500 mb-1">E-post</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm(f => ({ ...f, email: e.target.value }))}
                className="w-full border border-stone-200 rounded px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]"
                placeholder="partner@firma.no"
                required
                data-testid="input-partner-email"
              />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-stone-500 mb-1">
                Passord {editingId && t("partnereTab:laTomtForAaBeholde")}
              </label>
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm(f => ({ ...f, password: e.target.value }))}
                className="w-full border border-stone-200 rounded px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]"
                placeholder="••••••••"
                required={!editingId}
                minLength={6}
                data-testid="input-partner-password"
              />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-stone-500 mb-1">
                UTM-kilder (kommaseparert)
              </label>
              <input
                type="text"
                value={form.utmSources}
                onChange={(e) => setForm(f => ({ ...f, utmSources: e.target.value }))}
                className="w-full border border-stone-200 rounded px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37]"
                placeholder="vg, vg-native, influencer-anna"
                data-testid="input-partner-utm"
              />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-stone-500 mb-1">
                Front
              </label>
              <select
                value={form.frontId}
                onChange={(e) => setForm(f => ({ ...f, frontId: e.target.value }))}
                className="w-full border border-stone-200 rounded px-3 py-1.5 text-xs focus:outline-none focus:border-[#D4AF37] bg-white"
                data-testid="select-partner-front"
              >
                <option value="">Ingen front</option>
                {activeFronts.map(f => (
                  <option key={f.id} value={f.id} data-testid={`option-front-${f.slug}`}>
                    {f.name} ({f.slug})
                  </option>
                ))}
                {editingId && form.frontId && !frontById.get(form.frontId)?.isActive && frontById.get(form.frontId) && (
                  <option value={form.frontId}>
                    {frontById.get(form.frontId)!.name} ({frontById.get(form.frontId)!.slug}) — inaktiv
                  </option>
                )}
              </select>
              <p className="text-[9px] text-stone-400 mt-1">
                {t("partnereTab:brukesTilAaOppdageFeil")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm(f => ({ ...f, isActive: e.target.checked }))}
              className="rounded border-stone-300"
              data-testid="input-partner-active"
            />
            <label className="text-xs text-stone-600">Aktiv</label>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={createMutation.isPending || updateMutation.isPending}
              className="flex items-center gap-1 text-xs bg-[#D4AF37] hover:bg-[#C4A030] text-black px-4 py-1.5 rounded font-medium disabled:opacity-50"
              data-testid="button-save-partner"
            >
              <Check size={12} />
              {editingId ? "Oppdater" : "Opprett"}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="flex items-center gap-1 text-xs text-stone-500 hover:text-stone-700 px-3 py-1.5"
              data-testid="button-cancel-partner"
            >
              <X size={12} />
              {t("partnereTab:avbryt")}
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map(i => (
            <div key={i} className="bg-white border border-stone-200 rounded-none p-4 animate-pulse">
              <div className="h-3 bg-stone-100 rounded w-32 mb-2" />
              <div className="h-2 bg-stone-100 rounded w-48" />
            </div>
          ))}
        </div>
      ) : partnerList.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-none p-8 text-center">
          <Handshake size={32} className="mx-auto text-stone-300 mb-3" />
          <p className="text-sm text-stone-600 font-medium">{t("partnereTab:ingenPartnereEnnaa")}</p>
          <p className="text-xs text-stone-400 mt-1">{t("partnereTab:opprettEnPartnerForAa")}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {partnerList.map(p => (
            <div
              key={p.id}
              className={`bg-white border rounded-none p-4 flex items-center justify-between ${p.isActive ? "border-stone-200" : "border-stone-200 opacity-60"}`}
              data-testid={`partner-card-${p.id}`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-stone-800">{p.name}</span>
                  <span className={`text-[9px] px-1.5 py-0.5 rounded ${p.isActive ? "bg-stone-50 text-stone-700" : "bg-stone-100 text-stone-500"}`}>
                    {p.isActive ? "Aktiv" : "Inaktiv"}
                  </span>
                </div>
                <p className="text-[10px] text-stone-400 mt-0.5">
                  {p.email}
                  {p.frontId && frontById.get(p.frontId) ? (
                    <span className="ml-2 text-stone-500" data-testid={`text-partner-front-${p.id}`}>
                      · Front: {frontById.get(p.frontId)!.name} ({frontById.get(p.frontId)!.slug})
                    </span>
                  ) : (
                    <span className="ml-2 text-stone-300" data-testid={`text-partner-front-${p.id}`}>
                      · Ingen front
                    </span>
                  )}
                </p>
                {p.utmSources && p.utmSources.length > 0 && (
                  <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                    {p.utmSources.map((s, i) => (
                      <span key={i} className="text-[9px] bg-[#D4AF37]/10 text-[#B8941F] px-1.5 py-0.5 rounded font-mono">
                        {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 ml-3 shrink-0">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(`${baseUrl}/partner`);
                  }}
                  className="p-1.5 text-stone-400 hover:text-stone-600 hover:bg-stone-50 rounded"
                  title="Kopier dashboard-lenke"
                  data-testid={`button-copy-link-${p.id}`}
                >
                  <Copy size={12} />
                </button>
                <button
                  onClick={() => toggleMutation.mutate({ id: p.id, isActive: !p.isActive })}
                  className={`p-1.5 rounded ${p.isActive ? "text-stone-400 hover:text-stone-500 hover:bg-stone-50" : "text-stone-400 hover:text-[#D4AF37] hover:bg-stone-50"}`}
                  title={p.isActive ? "Deaktiver" : "Aktiver"}
                  data-testid={`button-toggle-${p.id}`}
                >
                  {p.isActive ? <X size={12} /> : <Check size={12} />}
                </button>
                <button
                  onClick={() => startEdit(p)}
                  className="p-1.5 text-stone-400 hover:text-stone-600 hover:bg-stone-50 rounded"
                  title={t("partnereTab:rediger")}
                  data-testid={`button-edit-${p.id}`}
                >
                  <Edit2 size={12} />
                </button>
                <button
                  onClick={() => {
                    if (confirm( t("partnereTab:slettPartnerPname", { pname: p.name }))) {
                      deleteMutation.mutate(p.id);
                    }
                  }}
                  className="p-1.5 text-stone-400 hover:text-stone-500 hover:bg-stone-50 rounded"
                  title={t("partnereTab:slett")}
                  data-testid={`button-delete-${p.id}`}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
