import { useCallback, useMemo, useState } from "react";
import { HubTabs, ORG_HUB_TABS } from "../shared/HubTabs";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, AiInsightRow, Card, Donut, StatusPill, ACCENTS, matrixcoreNav } from "../shared/_shell";
import { TeamMedlemDetaljDrawerOverlay, TeamMedlemRecord } from "../shared/TeamMedlemDetaljDrawer";
import { useOverlayParam } from "../shared/useOverlayParam";
import { InviterMedlemModal } from "../shared/InviterMedlemModal";
import { useAdminTeam, useUserInvites, type AdminTeamMember, type UserInviteRow } from "@/hooks/useAdminApi";
import { LoadingPanel, ErrorBanner, AdminEmptyState, describeError } from "../shared/_states";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.cyan;


const tabs = [
  "Organisasjon",
  "Team & roller",
  "AI-modeller",
  "Varsler",
  "Sikkerhet",
  "Fakturering",
  "Datapersonvern",
];

type Role = "Admin" | "Redaktør" | "Analytiker" | "Lese";

type Member = {
  id: string;
  name: string;
  email: string;
  role: Role;
  last: string;
  mfa: boolean;
  avatarUrl: string | null;
  // Task #2938 — Stilling/team forhåndsutfylt i drawer-inputs.
  title: string | null;
  team: string | null;
};

const ROLLE_MAP: Record<string, Role> = {
  admin: "Admin",
  owner: "Admin",
  editor: "Redaktør",
  redaktør: "Redaktør",
  redaktor: "Redaktør",
  analyst: "Analytiker",
  analytiker: "Analytiker",
  viewer: "Lese",
  lese: "Lese",
};

function mapRolle(role: string): Role {
  const normalisert = role.toLowerCase().trim();
  return ROLLE_MAP[normalisert] ?? "Lese";
}

function teamMedlemTilMember(t: AdminTeamMember): Member {
  return {
    id: t.id,
    name: t.name,
    email: t.email,
    role: mapRolle(t.role),
    last: "—",
    mfa: false,
    avatarUrl: t.avatarUrl ?? null,
    title: t.title ?? null,
    team: t.team ?? null,
  };
}

const roleTone: Record<Role, "info" | "warn" | "ok" | "neutral"> = {
  Admin: "warn",
  Redaktør: "info",
  Analytiker: "ok",
  Lese: "neutral",
};

const initials = (name: string) =>
  name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();

const memberColors = ["#0891B2", "#7C3AED", "#DB2777", "#059669", "#F59E0B", "#3B82F6", "#A855F7", "#EC4899", "#10B981", "#6366F1", "#F43F5E", "#0EA5E9"];

const roles: Role[] = ["Admin", "Redaktør", "Analytiker", "Lese"];
const areas = ["Nettbutikk", "Innhold", "Marked", "Koblinger", "Innstillinger", "AI"];

type Cell = "yes" | "no" | "read";

const matrix: Record<Role, Cell[]> = {
  "Admin":      ["yes", "yes",  "yes",  "yes",  "yes",  "yes"],
  "Redaktør":   ["yes", "yes",  "yes",  "no",   "no",   "yes"],
  "Analytiker": ["read","read", "read", "read", "no",   "yes"],
  "Lese":       ["read","read", "read", "no",   "no",   "no"],
};

function CellGlyph({ c }: { c: Cell }) {
  if (c === "yes")  return <span className="text-emerald-600 font-semibold">✓</span>;
  if (c === "read") return <span className="text-slate-500 text-[10px] tracking-wider uppercase">leser</span>;
  return <span className="text-slate-300">—</span>;
}

export default function TeamRoller() {
  const { t } = useTranslation();
  const teamQuery = useAdminTeam();
  const members: Member[] = useMemo(
    () => (teamQuery.data ?? []).map(teamMedlemTilMember),
    [teamQuery.data],
  );
  const buildMember = useCallback((m: Member, idx: number): TeamMedlemRecord => ({
    id: m.id,
    name: m.name,
    email: m.email,
    role: m.role,
    last: m.last,
    mfa: m.mfa,
    initials: initials(m.name),
    color: memberColors[idx % memberColors.length],
    avatarUrl: m.avatarUrl,
    title: m.title,
    team: m.team,
  }), []);
  const resolveMember = useCallback((id: string): TeamMedlemRecord | null => {
    const idx = members.findIndex((x) => x.id === id);
    return idx >= 0 ? buildMember(members[idx], idx) : null;
  }, [members, buildMember]);
  const [valgtMedlem, setValgtMedlem] = useOverlayParam<TeamMedlemRecord>("medlem", resolveMember);
  const [visInviter, setVisInviter] = useState(false);
  const invitesQuery = useUserInvites();
  const pendingInvites = (invitesQuery.data ?? []).filter((i) => i.status === "pending");

  const totaltMedlemmer = members.length;
  const rolleCount = useMemo(() => {
    const counts: Record<Role, number> = { Admin: 0, Redaktør: 0, Analytiker: 0, Lese: 0 };
    for (const m of members) counts[m.role] += 1;
    return counts;
  }, [members]);

  return (
    <>
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Team & roller"]}
      pageTitle={t("teams.page.title")}
      pageSubtitle={t("teams.page.subtitle")}
      nav={matrixcoreNav("team")}
      accent={accent}
      headerActions={
        <button onClick={() => setVisInviter(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-invite-member">+ Inviter medlem</button>
      }
    >
      <HubTabs activeId="team" tabs={ORG_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Team & roller</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-team-summary">
          {totaltMedlemmer} aktive medlemmer · {roles.length} roller · {invitesQuery.isLoading ? "…" : pendingInvites.length} åpne invitasjoner venter på aksept
        </div>
      </div>

      <div className="border-b border-slate-200">
        <div className="flex gap-6 -mb-px">
          {tabs.map((t, i) => {
            const active = i === 1;
            return (
              <button
                key={t}
                className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                data-testid={`tab-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {t}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card className="col-span-4">
          <div className="flex flex-col items-center justify-center py-2">
            <Donut value={totaltMedlemmer > 0 ? 100 : 0} label={String(totaltMedlemmer)} sub="medlemmer" color={accent.hex} size={140} />
            <div className="text-[11px] text-slate-500 mt-3">Synkronisert fra organisasjonens brukere</div>
          </div>
        </Card>
        <div className="col-span-8 grid grid-cols-2 gap-3">
          {[
            { slug: "admin",      label: "Admin",      count: rolleCount.Admin,      desc: "Full tilgang",         bg: "bg-cyan-50",    border: "border-cyan-200",    text: "text-cyan-700"    },
            { slug: "redaktor",   label: "Redaktør",   count: rolleCount["Redaktør"], desc: "Innhold + kampanjer", bg: "bg-blue-50",    border: "border-blue-200",    text: "text-blue-700"    },
            { slug: "analytiker", label: "Analytiker", count: rolleCount.Analytiker, desc: "Lese + rapport",       bg: "bg-emerald-50", border: "border-emerald-200", text: "text-emerald-700" },
            { slug: "lese",       label: "Lese",       count: rolleCount.Lese,       desc: "Kun lese-tilgang",     bg: "bg-slate-50",   border: "border-slate-200",   text: "text-slate-700"   },
          ].map((r) => (
            <button
              key={r.slug}
              data-testid={`chip-role-${r.slug}`}
              title={r.desc}
              className={`flex items-center gap-3 rounded-lg border ${r.border} ${r.bg} px-4 text-left h-16 hover:shadow-sm transition`}
            >
              <div className={`text-2xl font-semibold tabular-nums ${r.text}`}>{r.count}</div>
              <div className="min-w-0">
                <div className={`text-sm font-semibold ${r.text}`}>{r.label}</div>
                <div className="text-[11px] text-slate-500 truncate">{r.desc}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "MFA-GAP",  text: "Sjekk at alle administratorer har MFA aktivert",                       sub: "Be medlemmer uten MFA om å aktivere det — eller blokker innlogging fra ukjente nettverk." },
          { tone: "mulighet", label: "RYDDING", text: "Vurder rolle-rydding for medlemmer som ikke har vært aktive på 30 dager", sub: "Frigjør lisens eller send velkomst-tilbake til inaktive medlemmer." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Medlemmer" subtitle={`${totaltMedlemmer} av ${totaltMedlemmer} brukere`} className="col-span-7"
          action={
            <input
              type="text"
              placeholder="Søk i medlemmer…"
              className="text-[12px] border border-slate-200 rounded-md px-2 py-1 w-44 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              data-testid="input-search-members"
            />
          }
        >
          {teamQuery.isLoading ? (
            <LoadingPanel label="Laster medlemmer …" />
          ) : teamQuery.isError ? (
            <ErrorBanner
              title="Kunne ikke laste medlemmer"
              detail={describeError(teamQuery.error)}
              onRetry={() => teamQuery.refetch()}
            />
          ) : members.length === 0 ? (
            <AdminEmptyState testIdPrefix="empty-team-members" />
          ) : (
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Medlem</th>
                  <th className="text-left">Rolle</th>
                  <th className="text-left">Siste pålogging</th>
                  <th className="text-center">MFA</th>
                  <th className="text-right"></th>
                </tr>
              </thead>
              <tbody>
                {members.map((m, i) => (
                  <tr
                    key={m.email}
                    className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 transition"
                    onClick={() => setValgtMedlem(buildMember(m, i), m.id)}
                    data-testid={`row-member-${i}`}
                  >
                    <td className="py-2.5">
                      <div className="flex items-center gap-3">
                        {m.avatarUrl ? (
                          <img
                            src={m.avatarUrl}
                            alt=""
                            className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                            data-testid={`img-member-avatar-${i}`}
                          />
                        ) : (
                          <div
                            className="w-8 h-8 rounded-full grid place-items-center text-white text-[11px] font-semibold shrink-0"
                            style={{ background: memberColors[i % memberColors.length] }}
                          >
                            {initials(m.name)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="text-sm font-medium text-slate-800 truncate">{m.name}</div>
                            {m.team ? (
                              <span
                                className="inline-flex items-center text-[10px] font-medium text-slate-600 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 shrink-0"
                                data-testid={`badge-member-team-${i}`}
                              >
                                {m.team}
                              </span>
                            ) : (
                              <span
                                className="text-[10px] text-slate-300 shrink-0"
                                data-testid={`badge-member-team-${i}`}
                                aria-label="Ingen team"
                              >
                                —
                              </span>
                            )}
                          </div>
                          <div
                            className="text-[11px] text-slate-500 truncate"
                            data-testid={`text-member-title-${i}`}
                          >
                            {m.title ? m.title : <span className="text-slate-300">—</span>}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">{m.email}</div>
                        </div>
                      </div>
                    </td>
                    <td><StatusPill tone={roleTone[m.role]}>{m.role}</StatusPill></td>
                    <td className="text-[11px] text-slate-500 font-mono whitespace-nowrap">{m.last}</td>
                    <td className="text-center">
                      {m.mfa
                        ? <span className="inline-grid place-items-center w-5 h-5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold" aria-label="MFA aktiv">✓</span>
                        : <span className="inline-grid place-items-center w-5 h-5 rounded-full bg-rose-50 text-rose-700 text-[10px] font-bold" aria-label="MFA mangler">!</span>}
                    </td>
                    <td className="text-right">
                      <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-edit-member-${i}`}>Rediger →</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Roller & tilganger" subtitle="Hva hver rolle kan gjøre" className="col-span-5">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2 w-24">Rolle</th>
                {areas.map((a) => (
                  <th key={a} className="text-center font-medium">{a}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r} className="border-b border-slate-50 last:border-0" data-testid={`row-role-${r.toLowerCase()}`}>
                  <td className="py-2.5"><StatusPill tone={roleTone[r]}>{r}</StatusPill></td>
                  {matrix[r].map((c, i) => (
                    <td key={i} className="text-center" data-testid={`cell-${r.toLowerCase()}-${areas[i].toLowerCase()}`}>
                      <CellGlyph c={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1"><span className="text-emerald-600 font-semibold">✓</span> Full</span>
              <span className="flex items-center gap-1"><span className="text-slate-500 text-[10px] uppercase tracking-wider">leser</span> Kun lese</span>
              <span className="flex items-center gap-1"><span className="text-slate-300">—</span> Ingen</span>
            </div>
            <button className={`text-[11px] ${accent.text} hover:underline`} data-testid="btn-edit-roles">Rediger roller →</button>
          </div>
        </Card>
      </div>
      <InvitasjonerKort invites={invitesQuery.data ?? []} loading={invitesQuery.isLoading} error={invitesQuery.isError ? "Kunne ikke hente invitasjoner." : null} />
    </NerveShell>
    {valgtMedlem && <TeamMedlemDetaljDrawerOverlay record={valgtMedlem} onClose={() => setValgtMedlem(null)} />}
    {visInviter && <InviterMedlemModal onClose={() => setVisInviter(false)} />}
    </>
  );
}

function InvitasjonerKort({
  invites,
  loading,
  error,
}: {
  invites: UserInviteRow[];
  loading: boolean;
  error: string | null;
}) {
  const queryClient = useQueryClient();
  // Task #2945 — Hold rede på hvilken invitasjon som redigeres.
  const [redigerInvitasjon, setRedigerInvitasjon] = useState<UserInviteRow | null>(null);

  const resendMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/invites/${id}/resend`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Kunne ikke sende på nytt");
      }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] }),
  });

  const revokeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/invites/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Kunne ikke trekke tilbake");
      }
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/invites"] }),
  });

  const sorted = [...invites].sort((a, b) => {
    const order: Record<string, number> = { pending: 0, accepted: 1, expired: 2, revoked: 3 };
    return (order[a.status] ?? 9) - (order[b.status] ?? 9);
  });

  return (
    <Card title="Invitasjoner" subtitle={`${invites.length} totalt — ${invites.filter((i) => i.status === "pending").length} venter`} className="col-span-12">
      {loading && <div className="text-[12px] text-slate-500 py-4 text-center" data-testid="text-invites-loading">Henter invitasjoner …</div>}
      {error && <div className="text-[12px] text-rose-600 py-4 text-center" data-testid="text-invites-error">{error}</div>}
      {!loading && !error && sorted.length === 0 && (
        <div className="text-[12px] text-slate-500 py-4 text-center" data-testid="text-invites-empty">
          Ingen invitasjoner sendt enda. Bruk &quot;+ Inviter medlem&quot; for å sende den første.
        </div>
      )}
      {!loading && !error && sorted.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">E-post</th>
              <th className="text-left">Rolle</th>
              <th className="text-left">Stilling</th>
              <th className="text-left">Team</th>
              <th className="text-left">Status</th>
              <th className="text-left">Sendt</th>
              <th className="text-left">Utløper</th>
              <th className="text-right">Handling</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((inv) => (
              <tr key={inv.id} className="border-b border-slate-50 last:border-0" data-testid={`row-invite-${inv.id}`}>
                <td className="py-2.5 text-slate-800" data-testid={`text-invite-email-${inv.id}`}>{inv.email}</td>
                <td className="text-[12px] text-slate-700">{inv.role}</td>
                <td className="text-[12px] text-slate-700" data-testid={`text-invite-title-${inv.id}`}>
                  {inv.title ? inv.title : <span className="text-slate-300">—</span>}
                </td>
                <td className="text-[12px]" data-testid={`text-invite-team-${inv.id}`}>
                  {inv.team ? (
                    <span className="inline-flex items-center text-[11px] font-medium text-slate-600 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5">
                      {inv.team}
                    </span>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
                <td>
                  <StatusPill tone={
                    inv.status === "pending" ? "info" :
                    inv.status === "accepted" ? "ok" :
                    inv.status === "expired" ? "warn" : "neutral"
                  }>
                    {inv.status === "pending" ? "Venter" :
                     inv.status === "accepted" ? "Akseptert" :
                     inv.status === "expired" ? "Utløpt" : "Trukket"}
                  </StatusPill>
                </td>
                <td className="text-[11px] text-slate-500">{inv.emailSentAt ? new Date(inv.emailSentAt).toLocaleDateString("nb-NO") : "—"}</td>
                <td className="text-[11px] text-slate-500">{new Date(inv.expiresAt).toLocaleDateString("nb-NO")}</td>
                <td className="text-right">
                  {inv.status === "pending" ? (
                    <div className="inline-flex gap-1">
                      {/* Task #2945 — Rediger utestående invitasjon uten å rotere tokenet. */}
                      <button
                        onClick={() => setRedigerInvitasjon(inv)}
                        className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50 text-slate-700"
                        data-testid={`btn-invite-edit-${inv.id}`}
                      >
                        Rediger
                      </button>
                      <button
                        onClick={() => resendMutation.mutate(inv.id)}
                        disabled={resendMutation.isPending}
                        className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50 text-slate-700 disabled:opacity-50"
                        data-testid={`btn-invite-resend-${inv.id}`}
                      >
                        Send på nytt
                      </button>
                      <button
                        onClick={() => revokeMutation.mutate(inv.id)}
                        disabled={revokeMutation.isPending}
                        className="text-[11px] border border-rose-200 text-rose-700 rounded-md px-2 py-1 hover:bg-rose-50 disabled:opacity-50"
                        data-testid={`btn-invite-revoke-${inv.id}`}
                      >
                        Trekk tilbake
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {redigerInvitasjon && (
        <InviterMedlemModal
          editInvite={redigerInvitasjon}
          onClose={() => setRedigerInvitasjon(null)}
          onUpdated={() => setRedigerInvitasjon(null)}
        />
      )}
    </Card>
  );
}
