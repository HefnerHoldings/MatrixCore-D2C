import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEscClose } from "./_shell";
import type { UserInviteRow } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const ROLES: { value: string; label: string; sub: string }[] = [
  { value: "viewer", label: "Lese", sub: "Kun lese-tilgang" },
  { value: "marketer", label: "Marked", sub: "Markedsføring + kampanjer" },
  { value: "editor", label: "Redaktør", sub: "Innhold + kampanjer" },
  { value: "admin", label: "Admin", sub: "Full tilgang" },
  { value: "superadmin", label: "Superadmin", sub: "Bruker- og rollestyring" },
];

// Task #480 — per-front rolletyper
const FRONT_ROLES: { value: "owner" | "editor" | "viewer" | "custom"; label: string }[] = [
  { value: "owner", label: "Eier" },
  { value: "editor", label: "Redaktør" },
  { value: "viewer", label: "Lese" },
  { value: "custom", label: "Tilpasset" },
];

type FrontRoleEntry = { frontId: string; role: "owner" | "editor" | "viewer" | "custom"; customLabel?: string };
type FrontMeta = { id: string; slug: string; name: string };
type FrontsResponse = { activeFrontId: string | null; fronts: FrontMeta[] };

interface InviteResult {
  invite: { id: string; email: string; role: string; status: string };
  emailSent: boolean;
  acceptUrl: string;
}

export function InviterMedlemModal({
  onClose,
  onInvited,
  editInvite,
  onUpdated,
}: {
  onClose: () => void;
  onInvited?: (result: InviteResult) => void;
  // Task #2945 — Når satt, åpner modalen i redigerings-modus for en
  // utestående invitasjon. E-post er låst og tokenet røres ikke; kun
  // rolle, displayName, stilling, team og front-roller kan endres.
  editInvite?: UserInviteRow;
  onUpdated?: (invite: UserInviteRow) => void;
}) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const queryClient = useQueryClient();
  const isEdit = !!editInvite;
  const [email, setEmail] = useState(editInvite?.email ?? "");
  const [role, setRole] = useState(editInvite?.role ?? "viewer");
  const [displayName, setDisplayName] = useState(editInvite?.displayName ?? "");
  // Task #2944 — Forhåndsutfylt stilling og team. Settes på `users.title`/`users.team`
  // ved aksept så den nye kundebehandleren får riktig tittel fra første innlogging.
  const [title, setTitle] = useState(editInvite?.title ?? "");
  const [team, setTeam] = useState(editInvite?.team ?? "");
  const [frontRoles, setFrontRoles] = useState<FrontRoleEntry[]>(
    (editInvite?.frontRoles ?? []).map((fr) => ({
      frontId: fr.frontId,
      role: fr.role,
      customLabel: fr.customLabel,
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<InviteResult | null>(null);

  // Task #480 — hent fronter for per-front-rolle-tildeling
  const frontsQuery = useQuery<FrontsResponse>({
    queryKey: ["/api/admin/me/fronts"],
    staleTime: 30_000,
  });
  const fronts = frontsQuery.data?.fronts ?? [];

  function setFrontRole(frontId: string, role: FrontRoleEntry["role"] | null) {
    setFrontRoles((prev) => {
      const next = prev.filter((r) => r.frontId !== frontId);
      if (role) next.push({ frontId, role });
      return next;
    });
  }

  const inviteMutation = useMutation<InviteResult, Error>({
    mutationFn: async () => {
      const res = await fetch("/api/admin/invites", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          role,
          displayName: displayName.trim() || undefined,
          title: title.trim() || undefined,
          team: team.trim() || undefined,
          frontRoles: frontRoles.length > 0 ? frontRoles : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Kunne ikke sende invitasjon");
      return data as InviteResult;
    },
    onSuccess: (data) => {
      setResult(data);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] });
      onInvited?.(data);
    },
    onError: (err) => setError(err.message),
  });

  // Task #2945 — PATCH-mutasjon for redigering. Token og e-post sendes ikke;
  // backend bevarer eksisterende invitasjonslenke uendret.
  const updateMutation = useMutation<{ invite: UserInviteRow }, Error>({
    mutationFn: async () => {
      if (!editInvite) throw new Error("Mangler invitasjon");
      const res = await fetch(`/api/admin/invites/${editInvite.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          displayName: displayName.trim() ? displayName.trim() : null,
          title: title.trim() ? title.trim() : null,
          team: team.trim() ? team.trim() : null,
          frontRoles: frontRoles.length > 0 ? frontRoles : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Kunne ikke oppdatere invitasjon");
      return data as { invite: UserInviteRow };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] });
      onUpdated?.(data.invite);
      onClose();
    },
    onError: (err) => setError(err.message),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (isEdit) {
      updateMutation.mutate();
      return;
    }
    if (!email.trim()) {
      setError("E-post er påkrevd.");
      return;
    }
    inviteMutation.mutate();
  }

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-inviter-medlem">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-inviter-medlem" />
      <div className="relative z-10 min-h-screen grid place-items-center p-8 pointer-events-none">
        <div className="bg-white rounded-lg shadow-2xl w-full max-w-lg border border-slate-200 pointer-events-auto" data-testid="modal-inviter-medlem">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <div className="text-base font-semibold text-slate-900">{isEdit ? "Rediger invitasjon" : "Inviter medlem"}</div>
              <div className="text-[12px] text-slate-500 mt-0.5">
                {isEdit
                  ? "Lenken som allerede er sendt fungerer uendret."
                  : "Send invitasjon på e-post — gyldig i 7 dager."}
              </div>
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-inviter">Lukk</button>
          </div>

          {!result ? (
            <form onSubmit={submit} className="p-6 space-y-4" data-testid="form-inviter">
              <label className="block">
                <span className="text-[11px] tracking-wider text-slate-500 uppercase">E-post</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isEdit}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400 disabled:bg-slate-50 disabled:text-slate-500"
                  placeholder="navn@eksempel.no"
                  required
                  data-testid="input-invite-email"
                />
                {isEdit && (
                  <span className="block text-[10px] text-slate-400 mt-1">
                    E-post kan ikke endres — invitasjonslenken er knyttet til mottakeren.
                  </span>
                )}
              </label>

              <label className="block">
                <span className="text-[11px] tracking-wider text-slate-500 uppercase">Visningsnavn (valgfritt)</span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  placeholder="Fornavn Etternavn"
                  data-testid="input-invite-name"
                />
              </label>

              {/* Task #2944 — Forhåndsutfylt stilling og team. Begge valgfrie;
                  prefilles på `users.title`/`users.team` ved aksept. */}
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] tracking-wider text-slate-500 uppercase">Stilling (valgfritt)</span>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                    placeholder="Kundebehandler"
                    data-testid="input-invite-title"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] tracking-wider text-slate-500 uppercase">Team (valgfritt)</span>
                  <input
                    type="text"
                    value={team}
                    onChange={(e) => setTeam(e.target.value)}
                    className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
                    placeholder="Kundestøtte"
                    data-testid="input-invite-team"
                  />
                </label>
              </div>

              <div>
                <span className="text-[11px] tracking-wider text-slate-500 uppercase">Rolle</span>
                <div className="mt-1 grid grid-cols-1 gap-2">
                  {ROLES.map((r) => {
                    const active = role === r.value;
                    return (
                      <label
                        key={r.value}
                        className={`flex items-start gap-3 border rounded-md p-3 cursor-pointer ${active ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:bg-slate-50"}`}
                        data-testid={`radio-role-${r.value}`}
                      >
                        <input
                          type="radio"
                          name="role"
                          value={r.value}
                          checked={active}
                          onChange={() => setRole(r.value)}
                          className="mt-0.5"
                        />
                        <div>
                          <div className="text-sm font-medium text-slate-800">{r.label}</div>
                          <div className="text-[11px] text-slate-500">{r.sub}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Task #480 — per-front rolle-tildeling. Tom = ingen front-tilgang. */}
              {fronts.length > 0 && (
                <div data-testid="section-invite-front-roles">
                  <span className="text-[11px] tracking-wider text-slate-500 uppercase">Front-tilgang (valgfritt)</span>
                  <div className="text-[10px] text-slate-400 mt-0.5 mb-2">{"Velg hvilke fronter brukeren skal ha tilgang til, og rolle per front."}</div>
                  <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
                    {fronts.map((f) => {
                      const current = frontRoles.find((r) => r.frontId === f.id)?.role ?? "";
                      return (
                        <div key={f.id} className="flex items-center gap-3 px-3 py-2" data-testid={`row-front-role-${f.slug}`}>
                          <div className="text-sm text-slate-800 flex-1 truncate">{f.name}</div>
                          <select
                            value={current}
                            onChange={(e) => setFrontRole(f.id, (e.target.value || null) as FrontRoleEntry["role"] | null)}
                            className="text-[12px] border border-slate-200 rounded px-2 py-1 bg-white"
                            data-testid={`select-front-role-${f.slug}`}
                          >
                            <option value="">Ingen tilgang</option>
                            {FRONT_ROLES.map((r) => (
                              <option key={r.value} value={r.value}>{r.label}</option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {error && (
                <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-2" data-testid="text-invite-form-error">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
                  data-testid="btn-invite-avbryt"
                >
                  {"Avbryt"}
                </button>
                <button
                  type="submit"
                  disabled={isEdit ? updateMutation.isPending : inviteMutation.isPending}
                  className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
                  data-testid="btn-invite-send"
                >
                  {isEdit
                    ? (updateMutation.isPending ? "Lagrer …" : "Lagre endringer")
                    : (inviteMutation.isPending ? "Sender …" : "Send invitasjon")}
                </button>
              </div>
            </form>
          ) : (
            <div className="p-6 space-y-4" data-testid="invite-success">
              <div className={`rounded-md border p-3 text-sm ${result.emailSent ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                {result.emailSent
                  ? t("inviterMedlemModal.invitasjonSendt", { resultinviteemail: result.invite.email })
                  : "Invitasjon opprettet, men e-post kunne ikke sendes. Del lenken manuelt."}
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Invitasjonslenke</div>
                <input
                  readOnly
                  value={result.acceptUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full text-[12px] font-mono border border-slate-200 rounded-md px-3 py-2 bg-slate-50"
                  data-testid="input-invite-link"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5"
                  data-testid="btn-invite-ferdig"
                >
                  Ferdig
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
