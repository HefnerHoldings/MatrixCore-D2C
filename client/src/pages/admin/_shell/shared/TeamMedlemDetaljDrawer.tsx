import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAdminMe } from "@/hooks/useAdminMe";
import { useEscClose } from "./_shell";

function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-12 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type TeamMedlemRecord = {
  id: string;
  name: string;
  email: string;
  role: "Admin" | "Redaktør" | "Analytiker" | "Lese";
  last: string;
  mfa: boolean;
  initials: string;
  color: string;
  // Task #2933 — Profilbilde-URL fra `/api/admin/team`. null = ikke satt.
  avatarUrl?: string | null;
  // Task #2938 — Stilling/team fra `/api/admin/team`. Forhåndsutfylles i
  // superadmin-input-feltene under profilbilde-seksjonen.
  title?: string | null;
  team?: string | null;
};

const standardRecord: TeamMedlemRecord = {
  id: "—",
  name: "—",
  email: "—",
  role: "Admin",
  last: "—",
  mfa: false,
  initials: "—",
  color: "#0891B2",
  avatarUrl: null,
  title: null,
  team: null,
};

const roleTone: Record<TeamMedlemRecord["role"], string> = {
  Admin: "bg-amber-50 text-amber-700",
  Redaktør: "bg-blue-50 text-blue-700",
  Analytiker: "bg-emerald-50 text-emerald-700",
  Lese: "bg-slate-100 text-slate-700",
};

export function TeamMedlemDetaljDrawerOverlay({ onClose, record }: { onClose: () => void; record?: TeamMedlemRecord }) {
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const { user } = useAdminMe();
  const { toast } = useToast();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [savingAvatar, setSavingAvatar] = useState(false);
  // Lokalt overrides så bildet i headeren oppdateres umiddelbart etter
  // PATCH; team-listen invalideres parallelt og overskriver dette ved
  // neste fetch.
  const [localAvatar, setLocalAvatar] = useState<string | null | undefined>(undefined);
  const isSuperadmin = user?.role === "superadmin";
  const targetId = r.id;
  const isValidTarget = targetId && targetId !== "—";
  const currentAvatar = localAvatar !== undefined ? localAvatar : r.avatarUrl ?? null;
  // Task #2938 — Lokal state for stilling/team-input. Initialiseres fra
  // record og resettes når man bytter medlem (via key på drawer-mounting).
  const [titleInput, setTitleInput] = useState<string>(r.title ?? "");
  const [teamInput, setTeamInput] = useState<string>(r.team ?? "");
  const [savingProfileInfo, setSavingProfileInfo] = useState(false);
  const initialTitle = r.title ?? "";
  const initialTeam = r.team ?? "";
  const profileInfoDirty = titleInput !== initialTitle || teamInput !== initialTeam;

  const onSaveProfileInfo = async () => {
    if (!isValidTarget || !profileInfoDirty) return;
    setSavingProfileInfo(true);
    try {
      await apiRequest("PATCH", `/api/admin/users/${targetId}/profile-info`, {
        title: titleInput,
        team: teamInput,
      });
      void qc.invalidateQueries({ queryKey: ["/api/admin/team"] });
      toast({ title: "Stilling og team lagret", duration: 1800 });
    } catch (err) {
      toast({
        title: "Kunne ikke lagre stilling/team",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 2800,
      });
    } finally {
      setSavingProfileInfo(false);
    }
  };

  const persistAvatar = async (next: string | null) => {
    if (!isValidTarget) return;
    setSavingAvatar(true);
    try {
      const res = await apiRequest("PATCH", `/api/admin/users/${targetId}/avatar`, { avatarUrl: next });
      const data = await res.json().catch(() => null) as { avatarUrl?: string | null } | null;
      setLocalAvatar(data?.avatarUrl ?? null);
      void qc.invalidateQueries({ queryKey: ["/api/admin/team"] });
      toast({
        title: next ? "Profilbilde lagret" : "Profilbilde fjernet",
        duration: 1800,
      });
    } catch (err) {
      toast({
        title: "Kunne ikke lagre profilbilde",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 2800,
      });
    } finally {
      setSavingAvatar(false);
    }
  };

  const onAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({ title: "Velg en bildefil", variant: "destructive", duration: 2400 });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "Bildet er for stort (maks 5 MB)", variant: "destructive", duration: 2400 });
      return;
    }
    setSavingAvatar(true);
    try {
      // Samme to-stegs flyt som `/innstillinger`: be om signert PUT-URL,
      // PUT bildet direkte til GCS, og send opplastings-URLen til serveren
      // som normaliserer til /objects/<id> og setter ACL=public.
      const reqRes = await fetch("/api/uploads/request-url", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: file.name,
          size: file.size,
          contentType: file.type || "application/octet-stream",
        }),
      });
      if (!reqRes.ok) throw new Error(await reqRes.text());
      const { uploadURL } = (await reqRes.json()) as { uploadURL: string };
      const putRes = await fetch(uploadURL, {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!putRes.ok) throw new Error("upload_failed");
      await persistAvatar(uploadURL);
    } catch (err) {
      toast({
        title: "Kunne ikke lagre profilbilde",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
        duration: 2800,
      });
      setSavingAvatar(false);
    }
  };

  const onRemoveAvatar = () => {
    void persistAvatar(null);
  };

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-medlem-detalj">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-medlem-detalj" />
      <div className="absolute right-0 top-0 bottom-0 w-[560px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-team-medlem-detalj">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
          <div className="flex items-center gap-3">
            {currentAvatar ? (
              <img
                src={currentAvatar}
                alt=""
                className="w-10 h-10 rounded-full object-cover border border-slate-200"
                data-testid="img-medlem-avatar"
              />
            ) : (
              <div className="w-10 h-10 rounded-full text-white text-[12px] grid place-items-center font-semibold" style={{ background: r.color }} data-testid="placeholder-medlem-avatar">{r.initials}</div>
            )}
            <div>
              <div className="text-base font-semibold text-slate-900" data-testid="text-medlem-name">{r.name}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">{r.email}</div>
            </div>
          </div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
        </div>

        <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
          <section className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Rolle</div>
              <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded ${roleTone[r.role]}`}>{r.role}</span>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Sist innlogget</div>
              <div className="text-[13px] text-slate-700 font-mono">{r.last}</div>
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">MFA</div>
              {r.mfa
                ? <span className="text-[12px] font-semibold text-emerald-600">✓ Aktivert</span>
                : <span className="text-[12px] font-semibold text-rose-600">! Mangler</span>}
            </div>
            <div>
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Konto-status</div>
              <div className="text-[12px] font-semibold text-emerald-600">Aktiv</div>
            </div>
          </section>

          {/* Task #2933 — Superadmin kan sette/fjerne profilbilde på vegne
              av medlemmet. Andre roller ser bare bildet, ikke kontrollene. */}
          {isSuperadmin && (
            <section data-testid="section-medlem-avatar">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Profilbilde</div>
              <div className="flex items-center gap-3">
                {currentAvatar ? (
                  <img
                    src={currentAvatar}
                    alt=""
                    className="w-14 h-14 rounded-md object-cover border border-slate-200 bg-slate-50"
                    data-testid="img-medlem-avatar-preview"
                  />
                ) : (
                  <div
                    className="w-14 h-14 rounded-md grid place-items-center bg-slate-100 text-slate-500 text-sm font-mono"
                    data-testid="placeholder-medlem-avatar-preview"
                  >
                    {r.initials}
                  </div>
                )}
                <div className="flex flex-col gap-1.5">
                  <label
                    className={`inline-flex items-center justify-center text-xs font-medium px-3 py-1.5 rounded-md border cursor-pointer transition ${
                      savingAvatar || !isValidTarget
                        ? "border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                    data-testid="label-upload-medlem-avatar"
                  >
                    {savingAvatar
                      ? "Lagrer …"
                      : currentAvatar
                        ? "Bytt bilde"
                        : "Last opp bilde"}
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      disabled={savingAvatar || !isValidTarget}
                      onChange={onAvatarFileChange}
                      className="hidden"
                      data-testid="input-medlem-avatar-file"
                    />
                  </label>
                  {currentAvatar && (
                    <button
                      type="button"
                      onClick={onRemoveAvatar}
                      disabled={savingAvatar}
                      className="inline-flex items-center justify-center text-xs px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                      data-testid="btn-remove-medlem-avatar"
                    >
                      Fjern bilde
                    </button>
                  )}
                </div>
              </div>
              <div className="text-[11px] text-slate-500 mt-2">
                Endringen logges i admin-audit-loggen og vises i admin-menyen og kunde-vendt chat når medlemmet tar over.
              </div>
            </section>
          )}

          {/* Task #2938 — Superadmin kan sette stilling/tittel og team på
              andre kollegaer for raskere onboarding. Verdiene vises i den
              kunde-vendte chat-popoveren under agentens navn. */}
          {isSuperadmin && (
            <section data-testid="section-medlem-profile-info">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Stilling og team</div>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-500">Stilling</span>
                  <input
                    type="text"
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                    disabled={!isValidTarget || savingProfileInfo}
                    maxLength={120}
                    placeholder="f.eks. Kundebehandler"
                    className="text-sm border border-slate-200 rounded-md px-2.5 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40 disabled:bg-slate-50 disabled:text-slate-400"
                    data-testid="input-medlem-title"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-500">Team</span>
                  <input
                    type="text"
                    value={teamInput}
                    onChange={(e) => setTeamInput(e.target.value)}
                    disabled={!isValidTarget || savingProfileInfo}
                    maxLength={120}
                    placeholder="f.eks. Kundestøtte"
                    className="text-sm border border-slate-200 rounded-md px-2.5 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40 disabled:bg-slate-50 disabled:text-slate-400"
                    data-testid="input-medlem-team"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between mt-2">
                <div className="text-[11px] text-slate-500">
                  Tomt felt fjerner verdien. Logges i admin-audit-loggen.
                </div>
                <button
                  type="button"
                  onClick={() => void onSaveProfileInfo()}
                  disabled={!isValidTarget || !profileInfoDirty || savingProfileInfo}
                  className="text-xs font-medium px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed"
                  data-testid="btn-save-medlem-profile-info"
                >
                  {savingProfileInfo ? "Lagrer …" : "Lagre"}
                </button>
              </div>
            </section>
          )}
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-rose-600" data-testid="btn-fjern-medlem">Fjern medlem</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700" data-testid="btn-bytt-rolle">Bytt rolle</button>
          <button className="text-sm bg-cyan-600 text-white rounded-md px-3 py-1.5 hover:bg-cyan-700" data-testid="btn-send-mfa">Send MFA-påminnelse</button>
        </div>
      </div>
    </div>
  );
}

export default function TeamMedlemDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
      <TeamMedlemDetaljDrawerOverlay onClose={() => {}} />
    </div>
  );
}
