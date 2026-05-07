import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

import { useTranslation } from "react-i18next";
const ALL_MODULES = ["kampanjer", "artikler", "salg", "svindel", "varsler"] as const;
const MODULE_LABELS: Record<string, string> = {
  kampanjer: t("portalUsersTab:kampanjer"),
  artikler: "Artikler",
  salg: "Salg",
  svindel: "Svindel",
  varsler: "Varsler",
};

interface ModuleEntry {
  module: string;
  campaignId?: string | null;
}

interface PortalUser {
  id: string;
  email: string;
  name: string;
  active: boolean;
  nightReportSubscribed?: boolean;
  lastLogin: string | null;
  createdAt: string;
  modules: ModuleEntry[];
}

interface Campaign {
  id: string;
  name: string;
}

interface FormModuleState {
  enabled: boolean;
  campaignIds: string[];
  allCampaigns: boolean;
}

interface UpdatePayload {
  name: string;
  password?: string;
  nightReportSubscribed: boolean;
  modules: ModuleEntry[];
}

interface AlertInfo {
  configs: Array<{ id: string; campaignId: string; kpiType: string; operator: string; threshold: number; alertLevel: string; active: boolean }>;
  events: Array<{ id: string; kpiType: string; actualValue: number; threshold: number; alertLevel: string; read: boolean; createdAt: string }>;
}

const KPI_LABELS: Record<string, string> = { ctr: "CTR (%)", cpa: "CPA (kr)", roas: "ROAS", spend: "Forbruk (kr)", clicks: "Klikk", sales: "Salg" };

const ALERT_LEVEL_STYLES: Record<string, string> = {
  kritisk: "bg-stone-50 text-stone-600 border-stone-200",
  advarsel: "bg-stone-50 text-stone-600 border-stone-200",
  info: "bg-stone-100 text-stone-600 border-stone-200",
};

function AlertManagementPanel({ userId, alertInfo, campaigns, onRefresh }: { userId: string; alertInfo: AlertInfo; campaigns: { id: string; name: string }[]; onRefresh: () => void }) {
  const [showAdd, setShowAdd] = useState(false);
  const [newAlert, setNewAlert] = useState({ campaignId: "", kpiType: "ctr", operator: "over", threshold: "", alertLevel: "info" });
  const [saving, setSaving] = useState(false);

  const handleCreate = async () => {
    if (!newAlert.threshold) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/portal-users/${userId}/alerts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...newAlert, campaignId: newAlert.campaignId || null, threshold: parseFloat(newAlert.threshold) }),
        credentials: "include",
      });
      if (res.ok) { setShowAdd(false); setNewAlert({ campaignId: "", kpiType: "ctr", operator: "over", threshold: "", alertLevel: "info" }); onRefresh(); }
    } catch { /* ignore */ }
    setSaving(false);
  };

  const toggleActive = async (alertId: string, active: boolean) => {
    try {
      await fetch(`/api/admin/portal-alerts/${alertId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active }),
        credentials: "include",
      });
      onRefresh();
    } catch { /* ignore */ }
  };

  const deleteAlert = async (alertId: string) => {
    if (!confirm("Slette dette varselet?")) return;
    try {
      await fetch(`/api/admin/portal-alerts/${alertId}`, { method: "DELETE", credentials: "include" });
      onRefresh();
    } catch { /* ignore */ }
  };

  const inputClass = "bg-white text-stone-800 text-[11px] px-2 py-1.5 border border-stone-200 focus:border-[#D4AF37] focus:outline-none";

  return (
    <div className="mt-3 pt-3 border-t border-stone-200 w-full" data-testid={`alerts-portal-user-${userId}`}>
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs text-stone-600 font-medium">Varselkonfigurasjoner ({alertInfo.configs.length})</p>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="text-[10px] bg-[#D4AF37] text-[#1C1C1C] px-2 py-1 font-medium"
          data-testid={`button-add-alert-${userId}`}
        >
          + Nytt varsel
        </button>
      </div>

      {showAdd && (
        <div className="bg-stone-50 border border-stone-200 p-3 mb-3 space-y-2" data-testid={`form-new-alert-${userId}`}>
          <div className="grid grid-cols-2 gap-2">
            <select value={newAlert.kpiType} onChange={e => setNewAlert(p => ({ ...p, kpiType: e.target.value }))} className={inputClass} data-testid="select-alert-kpi">
              {Object.entries(KPI_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select value={newAlert.operator} onChange={e => setNewAlert(p => ({ ...p, operator: e.target.value }))} className={inputClass} data-testid="select-alert-operator">
              <option value="over">Over</option>
              <option value="under">Under</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" placeholder="Terskelverdi" value={newAlert.threshold} onChange={e => setNewAlert(p => ({ ...p, threshold: e.target.value }))} className={inputClass} data-testid="input-alert-threshold" />
            <select value={newAlert.alertLevel} onChange={e => setNewAlert(p => ({ ...p, alertLevel: e.target.value }))} className={inputClass} data-testid="select-alert-level">
              <option value="info">Info</option>
              <option value="advarsel">Advarsel</option>
              <option value="kritisk">Kritisk</option>
            </select>
          </div>
          {campaigns.length > 0 && (
            <select value={newAlert.campaignId} onChange={e => setNewAlert(p => ({ ...p, campaignId: e.target.value }))} className={`w-full ${inputClass}`} data-testid="select-alert-campaign">
              <option value="">{t("portalUsersTab:alleKampanjer")}</option>
              {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <div className="flex gap-2">
            <button onClick={handleCreate} disabled={saving || !newAlert.threshold} className="text-[11px] bg-[#D4AF37] text-[#1C1C1C] px-3 py-1.5 font-medium disabled:opacity-50" data-testid="button-save-alert">
              {saving ? t("portalUsersTab:lagrer") : "Opprett varsel"}
            </button>
            <button onClick={() => setShowAdd(false)} className="text-[11px] text-stone-400 px-3 py-1.5" data-testid="button-cancel-alert">{t("portalUsersTab:avbryt")}<//button>
          </div>
        </div>
      )}

      {alertInfo.configs.length === 0 ? (
        <p className="text-[11px] text-stone-400 mb-3">Ingen varsler konfigurert</p>
      ) : (
        <div className="space-y-1 mb-3">
          {alertInfo.configs.map(c => (
            <div key={c.id} className="flex items-center justify-between text-[11px] bg-stone-50 border border-stone-200 px-3 py-1.5" data-testid={`alert-config-${c.id}`}>
              <span className={`text-stone-800 ${!c.active ? "line-through opacity-50" : ""}`}>{KPI_LABELS[c.kpiType] || c.kpiType} {c.operator === "over" ? ">" : "<"} {c.threshold}</span>
              <div className="flex items-center gap-2">
                <span className={`text-[10px] px-1.5 py-0.5 border ${ALERT_LEVEL_STYLES[c.alertLevel] || ALERT_LEVEL_STYLES.info}`}>{c.alertLevel}</span>
                <button onClick={() => toggleActive(c.id, !c.active)} className={`text-[10px] ${c.active ? "text-stone-500" : "text-[#D4AF37]"}`} data-testid={`button-toggle-alert-${c.id}`}>
                  {c.active ? t("portalUsersTab:pause") : t("portalUsersTab:aktiver")}
                </button>
                <button onClick={() => deleteAlert(c.id)} className="text-[10px] text-stone-500" data-testid={`button-delete-alert-${c.id}`}>{t("portalUsersTab:slett")}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-stone-600 font-medium mb-2">Siste hendelser ({alertInfo.events.length})</p>
      {alertInfo.events.length === 0 ? (
        <p className="text-[11px] text-stone-400">Ingen hendelser</p>
      ) : (
        <div className="space-y-1">
          {alertInfo.events.slice(0, 10).map(e => (
            <div key={e.id} className="flex items-center justify-between text-[11px] bg-stone-50 border border-stone-200 px-3 py-1.5">
              <span className="text-stone-700">{KPI_LABELS[e.kpiType] || e.kpiType}: {Math.round(e.actualValue * 100) / 100} (terskel: {e.threshold})</span>
              <span className="text-stone-400">{new Date(e.createdAt).toLocaleDateString("nb-NO")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PortalUsersTab() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editingUser, setEditingUser] = useState<PortalUser | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [nightReportSubscribed, setNightReportSubscribed] = useState(false);
  const [alertUserId, setAlertUserId] = useState<string | null>(null);
  const [alertInfo, setAlertInfo] = useState<AlertInfo | null>(null);
  const [moduleStates, setModuleStates] = useState<Record<string, FormModuleState>>(() =>
    Object.fromEntries(ALL_MODULES.map(m => [m, { enabled: false, campaignIds: [], allCampaigns: true }]))
  );

  const { data: users = [], isLoading } = useQuery<PortalUser[]>({
    queryKey: ["admin-portal-users"],
    queryFn: async () => {
      const res = await fetch("/api/admin/portal-users", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load portal users");
      return res.json();
    },
  });

  const { data: campaigns = [] } = useQuery<Campaign[]>({
    queryKey: ["admin-campaigns-list"],
    queryFn: async () => {
      const res = await fetch("/api/ad-campaigns", { credentials: "include" });
      if (!res.ok) return [];
      const data = await res.json();
      return data.map((c: { id: string; name: string }) => ({ id: c.id, name: c.name }));
    },
  });

  const [moduleError, setModuleError] = useState("");

  function buildModulePayload(): ModuleEntry[] | null {
    const entries: ModuleEntry[] = [];
    for (const mod of ALL_MODULES) {
      const state = moduleStates[mod];
      if (!state.enabled) continue;
      if (mod === "kampanjer" && !state.allCampaigns) {
        if (state.campaignIds.length === 0) {
          setModuleError("Velg minst én kampanje, eller velg «Alle kampanjer»");
          return null;
        }
        for (const cId of state.campaignIds) {
          entries.push({ module: mod, campaignId: cId });
        }
      } else {
        entries.push({ module: mod, campaignId: null });
      }
    }
    setModuleError("");
    return entries;
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const modules = buildModulePayload();
      if (!modules) throw new Error("Ugyldig modultilgang");
      const res = await fetch("/api/admin/portal-users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, name, nightReportSubscribed, modules }),
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Feil ved opprettelse");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-portal-users"] });
      resetForm();
    },
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editingUser) return;
      const modules = buildModulePayload();
      if (!modules) throw new Error("Ugyldig modultilgang");
      const payload: UpdatePayload = { name, nightReportSubscribed, modules };
      if (password) payload.password = password;
      const res = await fetch(`/api/admin/portal-users/${editingUser.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        credentials: "include",
      });
      if (!res.ok) throw new Error("Feil ved oppdatering");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-portal-users"] });
      resetForm();
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const res = await fetch(`/api/admin/portal-users/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active }),
        credentials: "include",
      });
      if (!res.ok) throw new Error();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-portal-users"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/portal-users/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-portal-users"] }),
  });

  function resetForm() {
    setShowForm(false);
    setEditingUser(null);
    setEmail("");
    setName("");
    setPassword("");
    setNightReportSubscribed(false);
    setModuleStates(
      Object.fromEntries(ALL_MODULES.map(m => [m, { enabled: false, campaignIds: [], allCampaigns: true }]))
    );
  }

  function startEdit(user: PortalUser) {
    setEditingUser(user);
    setEmail(user.email);
    setName(user.name);
    setPassword("");
    setNightReportSubscribed(user.nightReportSubscribed === true);
    const states: Record<string, FormModuleState> = {};
    for (const mod of ALL_MODULES) {
      const entries = (user.modules || []).filter(e => e.module === mod);
      if (entries.length === 0) {
        states[mod] = { enabled: false, campaignIds: [], allCampaigns: true };
      } else {
        const hasCampaignScoped = entries.some(e => e.campaignId);
        states[mod] = {
          enabled: true,
          allCampaigns: !hasCampaignScoped,
          campaignIds: entries.filter(e => e.campaignId).map(e => e.campaignId!),
        };
      }
    }
    setModuleStates(states);
    setShowForm(true);
  }

  function toggleModule(mod: string) {
    setModuleStates(prev => ({
      ...prev,
      [mod]: { ...prev[mod], enabled: !prev[mod].enabled },
    }));
  }

  function toggleCampaignScope(mod: string) {
    setModuleStates(prev => ({
      ...prev,
      [mod]: { ...prev[mod], allCampaigns: !prev[mod].allCampaigns, campaignIds: [] },
    }));
  }

  function toggleCampaignId(mod: string, campaignId: string) {
    setModuleStates(prev => {
      const state = prev[mod];
      const ids = state.campaignIds.includes(campaignId)
        ? state.campaignIds.filter(id => id !== campaignId)
        : [...state.campaignIds, campaignId];
      return { ...prev, [mod]: { ...state, campaignIds: ids } };
    });
  }

  if (isLoading) {
    return <div className="p-6 text-center text-stone-400">Laster portalbrukere...</div>;
  }

  const fieldClass = "w-full bg-white text-stone-800 text-sm px-3 py-2 border border-stone-200 focus:border-[#D4AF37] focus:outline-none";

  return (
    <div className="space-y-4" data-testid="panel-portal-users">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-stone-800">Portalbrukere</h3>
          <p className="text-xs text-stone-400">{t("portalUsersTab:administrerTilgangTilMobilportalen")}</p>
        </div>
        <button
          onClick={() => { resetForm(); setShowForm(true); }}
          className="px-3 py-1.5 bg-[#D4AF37] text-[#1C1C1C] text-[11px] font-medium hover:bg-[#C4A030] transition-colors"
          data-testid="button-new-portal-user"
        >
          + Ny bruker
        </button>
      </div>

      {showForm && (
        <div className="bg-white border border-stone-200 p-4 space-y-3" data-testid="form-portal-user">
          <h4 className="text-xs font-bold text-stone-700">{editingUser ? t("portalUsersTab:redigerBruker") : "Ny portalbruker"}</h4>
          {!editingUser && (
            <input
              type="email"
              placeholder="E-post"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className={fieldClass}
              data-testid="input-portal-user-email"
            />
          )}
          <input
            type="text"
            placeholder="Navn"
            value={name}
            onChange={e => setName(e.target.value)}
            className={fieldClass}
            data-testid="input-portal-user-name"
          />
          <input
            type="password"
            placeholder={editingUser ? "Nytt passord (valgfritt)" : "Passord"}
            value={password}
            onChange={e => setPassword(e.target.value)}
            className={fieldClass}
            data-testid="input-portal-user-password"
          />
          <label className="flex items-center gap-2 cursor-pointer select-none" data-testid="label-night-report-subscribed">
            <input
              type="checkbox"
              checked={nightReportSubscribed}
              onChange={e => setNightReportSubscribed(e.target.checked)}
              className="accent-[#D4AF37]"
              data-testid="input-night-report-subscribed"
            />
            <span className="text-[11px] text-stone-600">
              {t("portalUsersTab:abonnerPaaDagligNattRapport")}
            </span>
          </label>
          <div>
            <label className="text-[11px] text-stone-500 block mb-2">Modultilgang</label>
            <div className="space-y-2">
              {ALL_MODULES.map(mod => {
                const state = moduleStates[mod];
                return (
                  <div key={mod} className="space-y-1.5">
                    <button
                      onClick={() => toggleModule(mod)}
                      className={`text-[11px] px-2.5 py-1 border transition-colors ${
                        state.enabled
                          ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#B8960C]"
                          : "bg-stone-50 border-stone-200 text-stone-400 hover:border-stone-300"
                      }`}
                      data-testid={`toggle-module-${mod}`}
                    >
                      {state.enabled ? "✓ " : ""}{MODULE_LABELS[mod]}
                    </button>
                    {mod === "kampanjer" && state.enabled && (
                      <div className="ml-4 space-y-1.5">
                        <div className="flex items-center gap-3">
                          <label className="text-[10px] text-stone-500 flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              checked={state.allCampaigns}
                              onChange={() => toggleCampaignScope(mod)}
                              className="accent-[#D4AF37]"
                              data-testid="radio-all-campaigns"
                            />
                            {t("portalUsersTab:alleKampanjer")}
                          </label>
                          <label className="text-[10px] text-stone-500 flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="radio"
                              checked={!state.allCampaigns}
                              onChange={() => toggleCampaignScope(mod)}
                              className="accent-[#D4AF37]"
                              data-testid="radio-specific-campaigns"
                            />
                            {t("portalUsersTab:velgSpesifikke")}
                          </label>
                        </div>
                        {!state.allCampaigns && (
                          <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                            {campaigns.map(c => (
                              <button
                                key={c.id}
                                onClick={() => toggleCampaignId(mod, c.id)}
                                className={`text-[10px] px-2 py-0.5 border ${
                                  state.campaignIds.includes(c.id)
                                    ? "bg-[#D4AF37]/10 border-[#D4AF37] text-[#B8960C]"
                                    : "bg-stone-50 border-stone-200 text-stone-400"
                                }`}
                                data-testid={`toggle-campaign-${c.id}`}
                              >
                                {c.name}
                              </button>
                            ))}
                            {campaigns.length === 0 && (
                              <span className="text-[10px] text-stone-400">{t("portalUsersTab:ingenKampanjerFunnet")}</span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={() => editingUser ? updateMutation.mutate() : createMutation.mutate()}
              disabled={createMutation.isPending || updateMutation.isPending}
              className="px-4 py-1.5 bg-[#D4AF37] text-[#1C1C1C] text-[11px] font-medium disabled:opacity-50"
              data-testid="button-save-portal-user"
            >
              {(createMutation.isPending || updateMutation.isPending) ? t("portalUsersTab:lagrer") : editingUser ? "Oppdater" : "Opprett"}
            </button>
            <button onClick={resetForm} className="px-3 py-1.5 text-[11px] text-stone-400 hover:text-stone-600" data-testid="button-cancel-portal-user">
              {t("portalUsersTab:avbryt")}
            </button>
          </div>
          {moduleError && (
            <p className="text-stone-500 text-[11px]" data-testid="text-module-error">{moduleError}</p>
          )}
          {createMutation.isError && (
            <p className="text-stone-500 text-[11px]" data-testid="text-portal-user-error">{(createMutation.error as Error).message}</p>
          )}
        </div>
      )}

      <div className="space-y-2">
        {users.map(user => (
          <div key={user.id} className="bg-white border border-stone-200 px-4 py-3" data-testid={`row-portal-user-${user.id}`}>
            <div className="flex items-center justify-between">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-stone-800 text-sm font-medium truncate">{user.name}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 ${user.active ? "bg-stone-50 text-stone-700" : "bg-stone-100 text-stone-400"}`}>
                    {user.active ? "Aktiv" : "Inaktiv"}
                  </span>
                  {user.nightReportSubscribed && (
                    <span
                      className="text-[10px] px-1.5 py-0.5 bg-[#D4AF37]/10 text-[#B8960C] border border-[#D4AF37]/30"
                      data-testid={`badge-night-report-${user.id}`}
                      title={t("portalUsersTab:abonnererPaaDagligNattRapport")}
                    >
                      {t("portalUsersTab:nattRapport")}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-stone-400 truncate">{user.email}</p>
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {(user.modules || []).map((entry, i) => (
                    <span key={i} className="text-[10px] bg-stone-100 text-stone-500 px-1.5 py-0.5">
                      {MODULE_LABELS[entry.module] || entry.module}
                      {entry.campaignId && <span className="text-stone-300 ml-1">(begrenset)</span>}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2 ml-4 shrink-0">
                <button onClick={() => startEdit(user)} className="text-[11px] text-[#D4AF37] hover:underline" data-testid={`button-edit-portal-user-${user.id}`}>
                  {t("portalUsersTab:rediger")}
                </button>
                {(user.modules || []).some(m => m.module === "varsler") && (
                  <button
                    onClick={async () => {
                      if (alertUserId === user.id) { setAlertUserId(null); setAlertInfo(null); return; }
                      setAlertUserId(user.id);
                      setAlertInfo(null);
                      try {
                        const res = await fetch(`/api/admin/portal-users/${user.id}/alerts`, { credentials: "include" });
                        if (res.ok) { setAlertInfo(await res.json()); } else { setAlertInfo({ configs: [], events: [] }); }
                      } catch { setAlertInfo({ configs: [], events: [] }); }
                    }}
                    className="text-[11px] text-stone-500 hover:text-stone-700"
                    data-testid={`button-alerts-portal-user-${user.id}`}
                  >
                    {alertUserId === user.id ? "Skjul varsler" : "Varsler"}
                  </button>
                )}
                <button
                  onClick={() => toggleActiveMutation.mutate({ id: user.id, active: !user.active })}
                  className={`text-[11px] ${user.active ? "text-stone-500" : "text-[#D4AF37]"}`}
                  data-testid={`button-toggle-portal-user-${user.id}`}
                >
                  {user.active ? "Deaktiver" : "Aktiver"}
                </button>
                <button
                  onClick={() => { if (confirm(`Slette ${user.name}?`)) deleteMutation.mutate(user.id); }}
                  className="text-[11px] text-stone-500"
                  data-testid={`button-delete-portal-user-${user.id}`}
                >
                  {t("portalUsersTab:slett")}
                </button>
              </div>
            </div>
            {alertUserId === user.id && alertInfo && (
              <AlertManagementPanel
                userId={user.id}
                alertInfo={alertInfo}
                campaigns={campaigns}
                onRefresh={async () => {
                  try {
                    const res = await fetch(`/api/admin/portal-users/${user.id}/alerts`, { credentials: "include" });
                    if (res.ok) setAlertInfo(await res.json());
                  } catch { /* ignore */ }
                }}
              />
            )}
          </div>
        ))}
        {users.length === 0 && (
          <p className="text-center text-stone-400 text-xs py-8">{t("portalUsersTab:ingenPortalbrukereOpprettetEnnaa")}</p>
        )}
      </div>
    </div>
  );
}
