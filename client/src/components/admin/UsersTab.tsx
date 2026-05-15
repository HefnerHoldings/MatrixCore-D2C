import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Edit, Trash2, Save, X, CheckCircle, AlertTriangle, Key, LogOut, ShieldCheck } from "lucide-react";
import { apiRequest, formatDateTime } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import { ROLE_LABELS, type UserRole } from "@shared/permissions";
import { useAdminMe } from "@/hooks/useAdminMe";

import { useTranslation } from "react-i18next";

const AUDIT_READ_PERMISSION = "audit:read";

export function UsersTab() {
  const { t } = useTranslation();
  const { user: me } = useAdminMe();
  const isSuperAdmin = me?.role === "superadmin";
  const [showCreate, setShowCreate] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [changingPassword, setChangingPassword] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newRole, setNewRole] = useState("admin");
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editRole, setEditRole] = useState("admin");
  const [passwordValue, setPasswordValue] = useState("");
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: userList = [], isLoading } = useQuery<any[]>({
    queryKey: ["admin-users"],
    queryFn: () => apiRequest<any[]>("/api/admin/users"),
  });

  const createUser = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/users", {
        method: "POST",
        body: JSON.stringify({ email: newEmail, password: newPassword, displayName: newDisplayName, role: newRole }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      setShowCreate(false);
      setNewEmail("");
      setNewPassword("");
      setNewDisplayName("");
      setNewRole("admin");
      toast({ title: "Bruker opprettet" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved opprettelse", description: err.message, variant: "destructive" });
    },
  });

  const updateUser = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      apiRequest(`/api/admin/users/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      setEditingUser(null);
      toast({ title: "Bruker oppdatert" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved oppdatering", description: err.message, variant: "destructive" });
    },
  });

  const deleteUser = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/admin/users/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast({ title: "Bruker slettet" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved sletting", description: err.message, variant: "destructive" });
    },
  });

  const updatePermissions = useMutation({
    mutationFn: ({ id, extraPermissions }: { id: string; extraPermissions: string[] }) =>
      apiRequest(`/api/admin/users/${id}/permissions`, {
        method: "PUT",
        body: JSON.stringify({ extraPermissions }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast({ title: "Tilganger oppdatert" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved oppdatering av tilganger", description: err.message, variant: "destructive" });
    },
  });

  const toggleAuditRead = (u: any) => {
    const current: string[] = Array.isArray(u.extraPermissions) ? u.extraPermissions : [];
    const has = current.includes(AUDIT_READ_PERMISSION);
    const next = has
      ? current.filter((p) => p !== AUDIT_READ_PERMISSION)
      : Array.from(new Set([...current, AUDIT_READ_PERMISSION]));
    updatePermissions.mutate({ id: u.id, extraPermissions: next });
  };

  const changePassword = useMutation({
    mutationFn: ({ id, newPassword: pw }: { id: string; newPassword: string }) =>
      apiRequest(`/api/admin/users/${id}/password`, {
        method: "PUT",
        body: JSON.stringify({ newPassword: pw }),
      }),
    onSuccess: () => {
      setChangingPassword(null);
      setPasswordValue("");
      toast({ title: "Passord endret" });
    },
    onError: (err: Error) => {
      toast({ title: "Feil ved passordendring", description: err.message, variant: "destructive" });
    },
  });

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-serif text-[#1C1C1C]" data-testid="text-users-title">Brukeradministrasjon</h2>
          <p className="text-stone-500 mt-1">{"Administrer brukere og tilganger"}</p>
        </div>
        <Button
          onClick={() => setShowCreate(true)}
          className="bg-[#D4AF37] hover:bg-[#C9A030] text-black"
          data-testid="button-create-user"
        >
          <Plus className="w-4 h-4 mr-2" />
          Ny bruker
        </Button>
      </div>

      {showCreate && (
        <div className="bg-white border border-stone-200 p-6 mb-6">
          <h3 className="text-lg font-semibold text-[#1C1C1C] mb-4">{"Opprett ny bruker"}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-sm text-stone-500 mb-1 block">E-post</label>
              <Input
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="bruker@eksempel.no"
                className="bg-stone-50 border-stone-200 text-[#1C1C1C]"
                data-testid="input-new-user-email"
              />
            </div>
            <div>
              <label className="text-sm text-stone-500 mb-1 block">Passord</label>
              <Input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minst 6 tegn"
                className="bg-stone-50 border-stone-200 text-[#1C1C1C]"
                data-testid="input-new-user-password"
              />
            </div>
            <div>
              <label className="text-sm text-stone-500 mb-1 block">Visningsnavn</label>
              <Input
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Navn"
                className="bg-stone-50 border-stone-200 text-[#1C1C1C]"
                data-testid="input-new-user-displayname"
              />
            </div>
            <div>
              <label className="text-sm text-stone-500 mb-1 block">Rolle</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                className="w-full bg-stone-50 border border-stone-200 text-[#1C1C1C] rounded-sm px-3 py-2"
                data-testid="select-new-user-role"
              >
                <option value="admin">{ROLE_LABELS.admin}</option>
                <option value="editor">{ROLE_LABELS.editor}</option>
                <option value="marketer">{ROLE_LABELS.marketer}</option>
                <option value="viewer">{ROLE_LABELS.viewer}</option>
              </select>
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <Button
              onClick={() => createUser.mutate()}
              disabled={!newEmail || !newPassword || createUser.isPending}
              className="bg-[#D4AF37] hover:bg-[#C9A030] text-black"
              data-testid="button-save-new-user"
            >
              {createUser.isPending ? "Oppretter..." : "Opprett bruker"}
            </Button>
            <Button
              variant="outline"
              onClick={() => setShowCreate(false)}
              className="border-stone-200 text-stone-600"
              data-testid="button-cancel-new-user"
            >
              {"Avbryt"}
            </Button>
          </div>
          {createUser.isError && (
            <p className="text-stone-500 text-sm mt-2">{(createUser.error as Error).message}</p>
          )}
        </div>
      )}

      <div className="bg-white border border-stone-200 overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-stone-500">{"Laster brukere..."}</div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-stone-200">
                <th className="text-left text-sm text-stone-500 font-medium px-4 py-3">{"Bruker"}</th>
                <th className="text-left text-sm text-stone-500 font-medium px-4 py-3">{"Rolle"}</th>
                <th className="text-left text-sm text-stone-500 font-medium px-4 py-3">{"Status"}</th>
                <th className="text-left text-sm text-stone-500 font-medium px-4 py-3">{"Siste innlogging"}</th>
                <th className="text-right text-sm text-stone-500 font-medium px-4 py-3">{"Handlinger"}</th>
              </tr>
            </thead>
            <tbody>
              {userList.map((u: any) => (
                <tr key={u.id} className="border-b border-stone-200 last:border-0" data-testid={`row-user-${u.id}`}>
                  <td className="px-4 py-3">
                    {editingUser?.id === u.id ? (
                      <Input
                        value={editDisplayName}
                        onChange={(e) => setEditDisplayName(e.target.value)}
                        className="bg-stone-50 border-stone-200 text-[#1C1C1C] w-48"
                        data-testid={`input-edit-displayname-${u.id}`}
                      />
                    ) : (
                      <div>
                        <div className="text-[#1C1C1C] font-medium" data-testid={`text-user-name-${u.id}`}>{u.displayName || u.email}</div>
                        <div className="text-stone-500 text-sm">{u.email}</div>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {editingUser?.id === u.id && u.role !== "superadmin" ? (
                      <select
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value)}
                        className="bg-stone-50 border border-stone-200 text-[#1C1C1C] rounded-sm px-2 py-1 text-sm"
                        data-testid={`select-edit-role-${u.id}`}
                      >
                        <option value="admin">{ROLE_LABELS.admin}</option>
                        <option value="editor">{ROLE_LABELS.editor}</option>
                        <option value="marketer">{ROLE_LABELS.marketer}</option>
                        <option value="viewer">{ROLE_LABELS.viewer}</option>
                      </select>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium ${
                          u.role === "superadmin" ? "bg-[#D4AF37]/20 text-[#D4AF37]" :
                          u.role === "admin" ? "bg-stone-100 text-stone-700" :
                          u.role === "editor" ? "bg-stone-100 text-stone-700" :
                          u.role === "marketer" ? "bg-stone-100 text-stone-700" :
                          "bg-stone-100 text-stone-700"
                        }`} data-testid={`text-user-role-${u.id}`}>
                          {ROLE_LABELS[u.role as UserRole] || u.role}
                        </span>
                        {Array.isArray(u.extraPermissions) && u.extraPermissions.includes(AUDIT_READ_PERMISSION) && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium bg-[#D4AF37]/10 text-[#8a7424] border border-[#D4AF37]/30"
                            title="Har tilgang til audit-loggen"
                            data-testid={`badge-audit-${u.id}`}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            Audit
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium ${
                      u.active ? "bg-stone-100 text-stone-700" : "bg-stone-100 text-stone-600"
                    }`} data-testid={`text-user-status-${u.id}`}>
                      {u.active ? "Aktiv" : "Deaktivert"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-stone-500" data-testid={`text-user-lastlogin-${u.id}`}>
                    {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Aldri"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {editingUser?.id === u.id ? (
                        <>
                          <Button
                            size="sm"
                            onClick={() => updateUser.mutate({ id: u.id, data: { displayName: editDisplayName, role: editRole } })}
                            className="bg-[#C4A030] hover:bg-stone-700 text-white text-xs"
                            data-testid={`button-save-user-${u.id}`}
                          >
                            <Save className="w-3 h-3" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingUser(null)}
                            className="border-stone-200 text-stone-600 text-xs"
                            data-testid={`button-cancel-edit-${u.id}`}
                          >
                            <X className="w-3 h-3" />
                          </Button>
                        </>
                      ) : (
                        <>
                          {changingPassword === u.id ? (
                            <div className="flex items-center gap-1">
                              <Input
                                type="password"
                                autoComplete="new-password"
                                value={passwordValue}
                                onChange={(e) => setPasswordValue(e.target.value)}
                                placeholder="Nytt passord"
                                className="bg-stone-50 border-stone-200 text-[#1C1C1C] w-32 h-8 text-xs"
                                data-testid={`input-change-password-${u.id}`}
                              />
                              <Button
                                size="sm"
                                onClick={() => changePassword.mutate({ id: u.id, newPassword: passwordValue })}
                                disabled={!passwordValue || passwordValue.length < 6}
                                className="bg-[#C4A030] hover:bg-stone-700 text-white text-xs h-8"
                                data-testid={`button-save-password-${u.id}`}
                              >
                                <Save className="w-3 h-3" />
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => { setChangingPassword(null); setPasswordValue(""); }}
                                className="border-stone-200 text-stone-600 text-xs h-8"
                              >
                                <X className="w-3 h-3" />
                              </Button>
                            </div>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setEditingUser(u);
                                  setEditDisplayName(u.displayName || "");
                                  setEditRole(u.role);
                                }}
                                className="text-stone-500 hover:text-[#1C1C1C]"
                                data-testid={`button-edit-user-${u.id}`}
                              >
                                <Edit className="w-4 h-4" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setChangingPassword(u.id)}
                                className="text-stone-500 hover:text-[#1C1C1C]"
                                title="Endre passord"
                                data-testid={`button-change-password-${u.id}`}
                              >
                                <Key className="w-4 h-4" />
                              </Button>
                              {isSuperAdmin && u.role !== "superadmin" && (() => {
                                const hasAudit = Array.isArray(u.extraPermissions) && u.extraPermissions.includes(AUDIT_READ_PERMISSION);
                                return (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => toggleAuditRead(u)}
                                    disabled={updatePermissions.isPending}
                                    className={hasAudit ? "text-[#D4AF37] hover:text-[#C9A030]" : "text-stone-500 hover:text-[#1C1C1C]"}
                                    title={hasAudit ? "Trekk tilbake audit-tilgang" : "Gi audit-tilgang"}
                                    data-testid={`button-toggle-audit-${u.id}`}
                                  >
                                    <ShieldCheck className="w-4 h-4" />
                                  </Button>
                                );
                              })()}
                              {u.role !== "superadmin" && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => updateUser.mutate({ id: u.id, data: { active: !u.active } })}
                                    className={u.active ? "text-stone-500 hover:text-stone-400" : "text-[#D4AF37] hover:text-[#D4AF37]"}
                                    title={u.active ? "Deaktiver" : "Aktiver"}
                                    data-testid={`button-toggle-active-${u.id}`}
                                  >
                                    {u.active ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => { if (confirm( t("usersTab.erDuSikkerPaaAt", { udisplayNameuemail: u.displayName || u.email }))) deleteUser.mutate(u.id); }}
                                    className="text-stone-500 hover:text-stone-500"
                                    data-testid={`button-delete-user-${u.id}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </>
                              )}
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </motion.div>
  );
}
