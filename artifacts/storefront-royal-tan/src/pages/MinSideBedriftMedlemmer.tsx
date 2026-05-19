// Task #2710 — Bedrifts-admins liste over invitasjoner.
// Task #2720 — Utvidet med aktiv medlems-liste, rolle-bytte og
// deaktivering. Backend: `GET /api/storefront/b2b/members` returnerer
// `members` (med rolle og isActive) i tillegg til `invitations`.
// Mutasjoner: `POST .../members/:id/role`, `POST .../members/:id/deactivate`
// og `POST .../members/:id/reactivate` (Task #2739 — re-aktivering av
// tidligere deaktiverte medlemmer slik at admin slipper å sende ny invitasjon).
// Self-/siste-admin-vakter håndteres av backend og vises som pene
// feilmeldinger via toast.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { portalFetch, portalFetchRaw } from "@/lib/portalFetch";

type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";
type MemberRole = "admin" | "purchaser" | "viewer";

interface Invitation {
  id: string;
  email: string;
  phone: string | null;
  role: string;
  canApproveAboveOre: number;
  status: InvitationStatus;
  effectiveStatus: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  acceptedAt: string | null;
}

interface Member {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
  isActive: boolean;
  canApproveAboveOre: number | null;
}

interface ApiResponse {
  members: Member[];
  invitations: Invitation[];
  pendingInvitations: Invitation[];
  viewerRole: "admin" | "purchaser" | "viewer" | string;
}

const STATUS_LABEL: Record<InvitationStatus, string> = {
  pending: "Aktiv",
  accepted: "Brukt",
  revoked: "Trukket tilbake",
  expired: "Utløpt",
};

const STATUS_COLOR: Record<InvitationStatus, { bg: string; fg: string }> = {
  pending: { bg: "#e6f4ea", fg: "#1e6b32" },
  accepted: { bg: "#eef2ff", fg: "#3730a3" },
  revoked: { bg: "#f3f4f6", fg: "#4b5563" },
  expired: { bg: "#fef2f2", fg: "#991b1b" },
};

const ROLE_LABEL: Record<string, string> = {
  admin: "Admin",
  purchaser: "Innkjøper",
  viewer: "Lesetilgang",
};

const ROLE_OPTIONS: MemberRole[] = ["admin", "purchaser", "viewer"];

const FILTERS: Array<{ value: "all" | InvitationStatus; label: string }> = [
  { value: "all", label: "Alle" },
  { value: "pending", label: "Aktive" },
  { value: "accepted", label: "Brukte" },
  { value: "expired", label: "Utløpte" },
  { value: "revoked", label: "Tilbaketrukket" },
];

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("nb-NO", {
      day: "2-digit", month: "long", year: "numeric",
    });
  } catch {
    return iso;
  }
}

function memberName(m: Member): string {
  const full = [m.firstName, m.lastName].filter(Boolean).join(" ").trim();
  return full || m.email || "Ukjent medlem";
}

// Bruker samme oreToKr-helper-pattern som MinSide.tsx for konsistent
// formatering på tvers av storefront-sidene (kr-suffiks, nb-NO-tall-format).
function formatOreAsKr(ore: number | null | undefined): string {
  if (!ore || ore <= 0) return "ingen grense";
  return `${Math.round(ore / 100).toLocaleString("nb-NO")} kr`;
}

function parseLimitKrToOre(input: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = input.trim();
  if (trimmed === "") return { ok: true, value: null };
  const parsed = Number(trimmed.replace(/\s+/g, "").replace(",", "."));
  if (!Number.isFinite(parsed) || parsed < 0) return { ok: false };
  return { ok: true, value: Math.round(parsed * 100) };
}

export default function MinSideBedriftMedlemmer() {
  const [data, setData] = useState<ApiResponse | null>(null);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [filter, setFilter] = useState<"all" | InvitationStatus>("all");
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitePhone, setInvitePhone] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "purchaser" | "viewer">("purchaser");
  const [inviteApproveKr, setInviteApproveKr] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteErr, setInviteErr] = useState<string | null>(null);
  const [limitDraft, setLimitDraft] = useState<Record<string, string>>({});
  const [limitError, setLimitError] = useState<Record<string, string>>({});

  function resetInviteForm() {
    setInviteEmail("");
    setInvitePhone("");
    setInviteRole("purchaser");
    setInviteApproveKr("");
    setInviteErr(null);
  }

  const load = useCallback(async () => {
    try {
      const res = await portalFetch<ApiResponse>("/api/storefront/b2b/members");
      if (res === null) {
        setAuthed(false);
        return;
      }
      setAuthed(true);
      setData(res);
      setErr(null);
    } catch (e) {
      setErr(String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    if (!data) return [];
    if (filter === "all") return data.invitations;
    return data.invitations.filter((inv) => inv.effectiveStatus === filter);
  }, [data, filter]);

  const counts = useMemo(() => {
    const acc: Record<string, number> = { all: 0, pending: 0, accepted: 0, revoked: 0, expired: 0 };
    for (const inv of data?.invitations ?? []) {
      acc.all += 1;
      acc[inv.effectiveStatus] = (acc[inv.effectiveStatus] ?? 0) + 1;
    }
    return acc;
  }, [data]);

  const isAdmin = data?.viewerRole === "admin";

  const sortedMembers = useMemo(() => {
    if (!data) return [];
    const rolePriority: Record<string, number> = { admin: 0, purchaser: 1, viewer: 2 };
    return [...data.members].sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      const ra = rolePriority[a.role] ?? 9;
      const rb = rolePriority[b.role] ?? 9;
      if (ra !== rb) return ra - rb;
      return memberName(a).localeCompare(memberName(b), "nb");
    });
  }, [data]);

  async function submitInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviteBusy(true);
    setInviteErr(null);
    try {
      const body: Record<string, unknown> = {
        email: inviteEmail.trim(),
        role: inviteRole,
      };
      const phoneTrim = invitePhone.trim();
      if (phoneTrim) body.phone = phoneTrim;
      const approveTrim = inviteApproveKr.trim();
      if (approveTrim) {
        const kr = Number(approveTrim.replace(",", "."));
        if (!Number.isFinite(kr) || kr < 0) {
          setInviteErr("Godkjennings-grense må være et tall i kroner.");
          setInviteBusy(false);
          return;
        }
        body.canApproveAboveOre = Math.round(kr * 100);
      }
      const res = await portalFetchRaw("/api/storefront/b2b/members/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const j = await res.json().catch(() => ({} as { email?: { delivered?: boolean; error?: string | null } }));
      const delivered = j.email?.delivered;
      setToast(delivered === false
        ? `Invitasjon lagret, men e-post feilet: ${j.email?.error ?? "ukjent feil"}. Du kan sende på nytt fra lista.`
        : "Invitasjon sendt.");
      setInviteOpen(false);
      resetInviteForm();
      await load();
    } catch (e) {
      setInviteErr(e instanceof Error ? e.message : String(e));
    } finally {
      setInviteBusy(false);
    }
  }

  async function mutateInvitation(id: string, action: "resend" | "revoke") {
    setBusyId(id);
    setToast(null);
    try {
      const res = await portalFetchRaw(
        `/api/storefront/b2b/invitations/${encodeURIComponent(id)}/${action}`,
        { method: "POST" },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      setToast(action === "resend" ? "Invitasjon sendt på nytt." : "Invitasjon trukket tilbake.");
      await load();
    } catch (e) {
      setToast(`Feil: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusyId(null);
    }
  }

  async function changeRole(memberId: string, role: MemberRole) {
    setBusyId(memberId);
    setToast(null);
    try {
      const res = await portalFetchRaw(
        `/api/storefront/b2b/members/${encodeURIComponent(memberId)}/role`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role }),
        },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      setToast(`Rolle oppdatert til ${ROLE_LABEL[role] ?? role}.`);
      await load();
    } catch (e) {
      setToast(`Feil: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusyId(null);
    }
  }

  async function reactivateMember(memberId: string, name: string) {
    setBusyId(memberId);
    setToast(null);
    try {
      const res = await portalFetchRaw(
        `/api/storefront/b2b/members/${encodeURIComponent(memberId)}/reactivate`,
        { method: "POST" },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      setToast(`${name} er re-aktivert.`);
      await load();
    } catch (e) {
      setToast(`Feil: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusyId(null);
    }
  }

  async function saveLimit(memberId: string) {
    const raw = limitDraft[memberId] ?? "";
    const parsed = parseLimitKrToOre(raw);
    if (!parsed.ok) {
      setLimitError((prev) => ({ ...prev, [memberId]: "Beløp må være et positivt tall i kroner." }));
      return;
    }
    setLimitError((prev) => {
      const next = { ...prev };
      delete next[memberId];
      return next;
    });
    setBusyId(memberId);
    setToast(null);
    try {
      const res = await portalFetchRaw(
        `/api/storefront/b2b/members/${encodeURIComponent(memberId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ canApproveAboveOre: parsed.value }),
        },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      setToast(
        parsed.value === null || parsed.value === 0
          ? "Godkjenningsgrense fjernet."
          : `Godkjenningsgrense satt til ${formatOreAsKr(parsed.value)}.`,
      );
      setLimitDraft((prev) => {
        const next = { ...prev };
        delete next[memberId];
        return next;
      });
      await load();
    } catch (e) {
      setToast(`Feil: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusyId(null);
    }
  }

  async function deactivateMember(memberId: string, name: string) {
    if (!window.confirm(`Deaktivere ${name}? Personen mister tilgang umiddelbart.`)) {
      return;
    }
    setBusyId(memberId);
    setToast(null);
    try {
      const res = await portalFetchRaw(
        `/api/storefront/b2b/members/${encodeURIComponent(memberId)}/deactivate`,
        { method: "POST" },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      setToast(`${name} er deaktivert.`);
      await load();
    } catch (e) {
      setToast(`Feil: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusyId(null);
    }
  }

  if (err) {
    return (
      <section data-testid="page-bedrift-medlemmer">
        <h1>Medlemmer og invitasjoner</h1>
        <div className="rt-error" data-testid="text-error">{err}</div>
      </section>
    );
  }

  if (authed === false) {
    return (
      <section data-testid="page-bedrift-medlemmer">
        <h1>Medlemmer og invitasjoner</h1>
        <p data-testid="text-not-authed">
          Du må være logget inn som bedrifts-bruker for å se denne siden.{" "}
          <Link href="/min-side" data-testid="link-go-login"><a className="rt-button">Logg inn</a></Link>
        </p>
      </section>
    );
  }

  if (data === null) {
    return (
      <section data-testid="page-bedrift-medlemmer">
        <h1>Medlemmer og invitasjoner</h1>
        <div className="rt-card">Laster …</div>
      </section>
    );
  }

  return (
    <section data-testid="page-bedrift-medlemmer">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0 }}>Medlemmer og invitasjoner</h1>
        {isAdmin && (
          <button
            type="button"
            className="rt-button"
            data-testid="button-open-invite"
            onClick={() => { resetInviteForm(); setInviteOpen(true); }}
          >
            Inviter ny
          </button>
        )}
      </div>
      <p className="rt-muted">
        Oversikt over medlemmer og invitasjoner på bedriftskontoen.{" "}
        <Link href="/min-side" data-testid="link-back-min-side">Tilbake til Min side</Link>.
      </p>

      {inviteOpen && (
        <div
          data-testid="modal-invite"
          role="dialog"
          aria-modal="true"
          aria-label="Inviter ny kollega"
          style={{
            position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)",
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: 16, zIndex: 1000,
          }}
          onClick={(e) => { if (e.target === e.currentTarget && !inviteBusy) setInviteOpen(false); }}
        >
          <form
            onSubmit={submitInvite}
            className="rt-card"
            style={{ background: "#fff", maxWidth: 480, width: "100%", padding: 24 }}
          >
            <h2 style={{ marginTop: 0 }}>Inviter ny kollega</h2>
            <p className="rt-muted" style={{ fontSize: "0.85rem" }}>
              Send en invitasjon på e-post. Mottakeren får en lenke for å aktivere kontoen.
            </p>

            <label style={{ display: "block", marginTop: 12, fontSize: "0.85rem" }}>
              E-post
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                data-testid="input-invite-email"
                disabled={inviteBusy}
                style={{ display: "block", width: "100%", padding: 8, marginTop: 4, border: "1px solid #d1d5db", borderRadius: 6 }}
              />
            </label>

            <label style={{ display: "block", marginTop: 12, fontSize: "0.85rem" }}>
              Telefon (valgfri)
              <input
                type="tel"
                value={invitePhone}
                onChange={(e) => setInvitePhone(e.target.value)}
                data-testid="input-invite-phone"
                disabled={inviteBusy}
                style={{ display: "block", width: "100%", padding: 8, marginTop: 4, border: "1px solid #d1d5db", borderRadius: 6 }}
              />
            </label>

            <label style={{ display: "block", marginTop: 12, fontSize: "0.85rem" }}>
              Rolle
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as "admin" | "purchaser" | "viewer")}
                data-testid="select-invite-role"
                disabled={inviteBusy}
                style={{ display: "block", width: "100%", padding: 8, marginTop: 4, border: "1px solid #d1d5db", borderRadius: 6 }}
              >
                <option value="purchaser">Innkjøper</option>
                <option value="admin">Admin</option>
                <option value="viewer">Lesetilgang</option>
              </select>
            </label>

            <label style={{ display: "block", marginTop: 12, fontSize: "0.85rem" }}>
              Godkjennings-grense i kroner (valgfri)
              <input
                type="text"
                inputMode="decimal"
                placeholder="f.eks. 25000"
                value={inviteApproveKr}
                onChange={(e) => setInviteApproveKr(e.target.value)}
                data-testid="input-invite-approve-kr"
                disabled={inviteBusy}
                style={{ display: "block", width: "100%", padding: 8, marginTop: 4, border: "1px solid #d1d5db", borderRadius: 6 }}
              />
              <span className="rt-muted" style={{ fontSize: "0.75rem" }}>
                La stå tom for ingen egen grense.
              </span>
            </label>

            {inviteErr && (
              <div
                data-testid="text-invite-error"
                style={{ marginTop: 12, padding: 8, background: "#fef2f2", color: "#991b1b", borderRadius: 6, fontSize: "0.85rem" }}
              >
                {inviteErr}
              </div>
            )}

            <div style={{ display: "flex", gap: 8, marginTop: 16, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="rt-button rt-button-secondary"
                data-testid="button-cancel-invite"
                disabled={inviteBusy}
                onClick={() => { setInviteOpen(false); resetInviteForm(); }}
              >
                Avbryt
              </button>
              <button
                type="submit"
                className="rt-button"
                data-testid="button-submit-invite"
                disabled={inviteBusy}
              >
                {inviteBusy ? "Sender …" : "Send invitasjon"}
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div
          data-testid="text-toast"
          className="rt-card"
          style={{ marginTop: 12, background: "#f8fafc" }}
        >
          {toast}
        </div>
      )}

      <h2 style={{ marginTop: 24 }}>Medlemmer ({sortedMembers.length})</h2>
      {sortedMembers.length === 0 ? (
        <div className="rt-card" data-testid="text-no-members">
          Ingen aktive medlemmer på kontoen ennå.
        </div>
      ) : (
        <ul className="rt-card-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {sortedMembers.map((m) => {
            const name = memberName(m);
            const roleLabel = ROLE_LABEL[m.role] ?? m.role;
            const isBusy = busyId === m.id;
            const canEdit = isAdmin && m.isActive;
            return (
              <li key={m.id} style={{ marginBottom: 12 }}>
                <div className="rt-card" data-testid={`row-member-${m.id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
                    <div>
                      <strong data-testid={`text-member-name-${m.id}`}>{name}</strong>
                      {m.email && (
                        <div className="rt-muted" style={{ fontSize: "0.85rem" }} data-testid={`text-member-email-${m.id}`}>
                          {m.email}
                        </div>
                      )}
                    </div>
                    <span
                      data-testid={`badge-member-status-${m.id}`}
                      style={{
                        background: m.isActive ? "#e6f4ea" : "#f3f4f6",
                        color: m.isActive ? "#1e6b32" : "#4b5563",
                        padding: "4px 10px",
                        borderRadius: 999,
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        textTransform: "uppercase",
                        letterSpacing: 0.5,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {m.isActive ? "Aktiv" : "Deaktivert"}
                    </span>
                  </div>

                  <div style={{ display: "flex", gap: 12, marginTop: 12, flexWrap: "wrap", alignItems: "center" }}>
                    <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.85rem" }}>
                      <span className="rt-muted">Rolle:</span>
                      {canEdit ? (
                        <select
                          data-testid={`select-member-role-${m.id}`}
                          value={ROLE_OPTIONS.includes(m.role as MemberRole) ? m.role : "viewer"}
                          disabled={isBusy}
                          onChange={(e) => void changeRole(m.id, e.target.value as MemberRole)}
                          style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #d1d5db" }}
                        >
                          {ROLE_OPTIONS.map((r) => (
                            <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                          ))}
                        </select>
                      ) : (
                        <span data-testid={`text-member-role-${m.id}`} style={{ fontWeight: 600 }}>
                          {roleLabel}
                        </span>
                      )}
                    </label>

                    {canEdit && (
                      <button
                        type="button"
                        className="rt-button rt-button-secondary"
                        data-testid={`button-deactivate-member-${m.id}`}
                        disabled={isBusy}
                        onClick={() => void deactivateMember(m.id, name)}
                      >
                        {isBusy ? "Jobber …" : "Deaktiver"}
                      </button>
                    )}

                    {isAdmin && !m.isActive && (
                      <button
                        type="button"
                        className="rt-button"
                        data-testid={`button-reactivate-member-${m.id}`}
                        disabled={isBusy}
                        onClick={() => void reactivateMember(m.id, name)}
                      >
                        {isBusy ? "Jobber …" : "Re-aktiver"}
                      </button>
                    )}
                  </div>

                  {m.role === "purchaser" && (
                    <div
                      style={{ display: "flex", gap: 12, marginTop: 12, flexWrap: "wrap", alignItems: "center" }}
                      data-testid={`row-member-limit-${m.id}`}
                    >
                      <span className="rt-muted" style={{ fontSize: "0.85rem" }}>
                        Godkjenningsgrense:
                      </span>
                      {canEdit ? (
                        <>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            inputMode="numeric"
                            data-testid={`input-member-limit-${m.id}`}
                            disabled={isBusy}
                            placeholder={
                              m.canApproveAboveOre && m.canApproveAboveOre > 0
                                ? String(Math.round(m.canApproveAboveOre / 100))
                                : "0"
                            }
                            value={
                              limitDraft[m.id] ??
                              (m.canApproveAboveOre && m.canApproveAboveOre > 0
                                ? String(Math.round(m.canApproveAboveOre / 100))
                                : "")
                            }
                            onChange={(e) =>
                              setLimitDraft((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                            style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid #d1d5db", width: 120 }}
                          />
                          <span className="rt-muted" style={{ fontSize: "0.85rem" }}>kr (tom = ingen)</span>
                          <button
                            type="button"
                            className="rt-button"
                            data-testid={`button-save-member-limit-${m.id}`}
                            disabled={isBusy || limitDraft[m.id] === undefined}
                            onClick={() => void saveLimit(m.id)}
                          >
                            {isBusy ? "Lagrer …" : "Lagre"}
                          </button>
                          <span
                            className="rt-muted"
                            style={{ fontSize: "0.8rem" }}
                            data-testid={`text-member-limit-current-${m.id}`}
                          >
                            Nå: {formatOreAsKr(m.canApproveAboveOre)}
                          </span>
                        </>
                      ) : (
                        <span
                          data-testid={`text-member-limit-${m.id}`}
                          style={{ fontWeight: 600, fontSize: "0.85rem" }}
                        >
                          {formatOreAsKr(m.canApproveAboveOre)}
                        </span>
                      )}
                      {limitError[m.id] && (
                        <div
                          className="rt-error"
                          data-testid={`text-member-limit-error-${m.id}`}
                          style={{ flexBasis: "100%", fontSize: "0.85rem" }}
                        >
                          {limitError[m.id]}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!isAdmin && (
        <p className="rt-muted" style={{ marginTop: 12 }} data-testid="text-member-viewer-note">
          Du kan se medlems-lista, men kun en admin kan endre roller eller deaktivere medlemmer.
        </p>
      )}

      <h2 style={{ marginTop: 32 }}>Invitasjoner</h2>

      <div
        role="tablist"
        aria-label="Filtrer invitasjoner"
        style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, marginBottom: 16 }}
      >
        {FILTERS.map((f) => {
          const active = filter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`button-filter-${f.value}`}
              onClick={() => setFilter(f.value)}
              style={{
                padding: "6px 12px",
                borderRadius: 999,
                border: "1px solid",
                borderColor: active ? "#1f2937" : "#d1d5db",
                background: active ? "#1f2937" : "#ffffff",
                color: active ? "#ffffff" : "#1f2937",
                cursor: "pointer",
                fontSize: "0.85rem",
              }}
            >
              {f.label} <span style={{ opacity: 0.7 }}>({counts[f.value] ?? 0})</span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="rt-card" data-testid="text-no-invitations">
          {filter === "all"
            ? "Ingen invitasjoner sendt ennå."
            : `Ingen invitasjoner med status «${STATUS_LABEL[filter as InvitationStatus]}»`}.
        </div>
      ) : (
        <ul className="rt-card-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {filtered.map((inv) => {
            const status = inv.effectiveStatus;
            const color = STATUS_COLOR[status];
            const roleLabel = ROLE_LABEL[inv.role] ?? inv.role;
            const canResend = isAdmin && status !== "accepted";
            const canRevoke = isAdmin && status === "pending";
            return (
              <li key={inv.id} style={{ marginBottom: 12 }}>
                <div className="rt-card" data-testid={`row-invitation-${inv.id}`}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
                    <div>
                      <strong data-testid={`text-invitation-email-${inv.id}`}>{inv.email}</strong>
                      <div className="rt-muted" style={{ fontSize: "0.85rem" }}>
                        <span data-testid={`text-invitation-role-${inv.id}`}>{roleLabel}</span>
                        {" · "}
                        Sendt {formatDate(inv.createdAt)}
                      </div>
                    </div>
                    <span
                      data-testid={`badge-invitation-status-${inv.id}`}
                      style={{
                        background: color.bg,
                        color: color.fg,
                        padding: "4px 10px",
                        borderRadius: 999,
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        textTransform: "uppercase",
                        letterSpacing: 0.5,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {STATUS_LABEL[status]}
                    </span>
                  </div>

                  <div
                    className="rt-muted"
                    style={{ fontSize: "0.8rem", marginTop: 8 }}
                    data-testid={`text-invitation-expiry-${inv.id}`}
                  >
                    {status === "accepted" && inv.acceptedAt
                      ? `Akseptert ${formatDate(inv.acceptedAt)}.`
                      : status === "expired"
                        ? `Utløp ${formatDate(inv.expiresAt)} — invitasjonen er ikke lenger gyldig.`
                        : status === "revoked"
                          ? "Trukket tilbake."
                          : `Gyldig til ${formatDate(inv.expiresAt)}.`}
                  </div>

                  {(canResend || canRevoke) && (
                    <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                      {canResend && (
                        <button
                          type="button"
                          className="rt-button"
                          data-testid={`button-resend-invitation-${inv.id}`}
                          disabled={busyId === inv.id}
                          onClick={() => void mutateInvitation(inv.id, "resend")}
                        >
                          {busyId === inv.id ? "Sender …" : "Send på nytt"}
                        </button>
                      )}
                      {canRevoke && (
                        <button
                          type="button"
                          className="rt-button rt-button-secondary"
                          data-testid={`button-revoke-invitation-${inv.id}`}
                          disabled={busyId === inv.id}
                          onClick={() => void mutateInvitation(inv.id, "revoke")}
                        >
                          Trekk tilbake
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!isAdmin && (
        <p className="rt-muted" style={{ marginTop: 12 }} data-testid="text-viewer-note">
          Du ser denne lista, men kun en admin på bedriftskontoen kan sende invitasjoner på nytt eller trekke dem tilbake.
        </p>
      )}
    </section>
  );
}
