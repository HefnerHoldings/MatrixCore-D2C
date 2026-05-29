// Task #3093 — Oversikts-tabell for superadmin/teamleder: se hvilke kolleger
// som har slått av kritiske e-postvarsler og send in-app-anbefalinger.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { PREF_CATEGORIES, PREF_CHANNELS, type PrefChannel } from "./NotificationPreferencesPanel";

const CRITICAL_CATEGORIES = new Set(["system", "drift", "sikkerhet", "betaling"]);

interface TeamUser {
  userId: string;
  displayName: string;
  email: string;
  role: string;
  preferences: Record<string, boolean>;
}

interface CriticalAlert {
  category: string;
  channel: string;
  usersEnabled: number;
  totalUsers: number;
}

interface TeamPrefsResponse {
  users: TeamUser[];
  criticalAlerts: CriticalAlert[];
  categories: string[];
  channels: string[];
}

const CHANNEL_LABELS: Record<PrefChannel, string> = {
  inbox: "Innboks",
  email: "E-post",
  push: "Push",
};

const CAT_LABEL = (cat: string) =>
  PREF_CATEGORIES.find((c) => c.value === cat)?.label ?? cat;

function CriticalAlertsBar({ alerts }: { alerts: CriticalAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <div
      className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
      role="alert"
      data-testid="region-critical-alerts"
    >
      <p className="font-semibold mb-1">Advarsel: ingen mottar e-post for kritiske kategorier</p>
      <ul className="list-disc list-inside space-y-0.5">
        {alerts.map((a) => (
          <li key={`${a.category}:${a.channel}`} data-testid={`alert-no-email-${a.category}`}>
            <span className="font-medium">{CAT_LABEL(a.category)}</span> — 0 av {a.totalUsers} admins har e-post skrudd på.
            Ingen vil motta e-post hvis dette kategorien utløses.
          </li>
        ))}
      </ul>
    </div>
  );
}

function NudgeButton({
  user,
  disabledEmailCats,
}: {
  user: TeamUser;
  disabledEmailCats: string[];
}) {
  const [sent, setSent] = useState(false);
  const nudge = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/drift-inbox/team-preferences/nudge", {
        targetUserId: user.userId,
        categories: disabledEmailCats,
      });
      if (!res.ok) throw new Error("Kunne ikke sende anbefaling");
    },
    onSuccess: () => setSent(true),
  });

  if (disabledEmailCats.length === 0) return null;

  return (
    <button
      type="button"
      onClick={() => nudge.mutate()}
      disabled={nudge.isPending || sent}
      className="px-2 py-0.5 text-xs border border-amber-400 text-amber-700 rounded hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap"
      title={`Send in-app-anbefaling til ${user.displayName} om å slå på e-post`}
      data-testid={`button-nudge-${user.userId}`}
    >
      {sent ? "Anbefaling sendt" : nudge.isPending ? "Sender…" : "Send anbefaling"}
    </button>
  );
}

export function TeamVarselOversikt() {
  const qc = useQueryClient();
  const [filterCriticalOnly, setFilterCriticalOnly] = useState(false);

  const teamQuery = useQuery<TeamPrefsResponse>({
    queryKey: ["drift-inbox-team-prefs"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/drift-inbox/team-preferences");
      return (await res.json()) as TeamPrefsResponse;
    },
  });

  const visibleCategories = filterCriticalOnly
    ? PREF_CATEGORIES.filter((c) => CRITICAL_CATEGORIES.has(c.value))
    : PREF_CATEGORIES;

  if (teamQuery.isLoading) {
    return (
      <div className="text-xs text-slate-500 py-4" data-testid="text-team-loading">
        Laster team-oversikt…
      </div>
    );
  }

  if (teamQuery.isError) {
    return (
      <div className="text-xs text-red-600 py-4" data-testid="text-team-error">
        Kunne ikke laste team-oversikten. Prøv igjen.
      </div>
    );
  }

  const data = teamQuery.data;
  if (!data) return null;

  const { users, criticalAlerts } = data;

  return (
    <section className="space-y-4" data-testid="region-team-oversikt">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Team-oversikt</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Viser varsel-preferanser for alle aktive admins i denne tenanten. Rød celle = e-post er av.
          </p>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer" data-testid="label-critical-filter">
          <input
            type="checkbox"
            checked={filterCriticalOnly}
            onChange={(e) => setFilterCriticalOnly(e.target.checked)}
            className="rounded"
            data-testid="checkbox-critical-filter"
          />
          Vis kun kritiske kategorier
        </label>
      </div>

      <CriticalAlertsBar alerts={criticalAlerts} />

      {users.length === 0 ? (
        <p className="text-xs text-slate-400 italic" data-testid="text-no-users">
          Ingen admin-brukere funnet.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[640px]">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3 font-medium sticky left-0 bg-white">Bruker</th>
                {visibleCategories.map((cat) =>
                  PREF_CHANNELS.map((ch) => (
                    <th
                      key={`${cat.value}:${ch}`}
                      className="py-2 pr-2 font-medium whitespace-nowrap"
                      data-testid={`th-${cat.value}-${ch}`}
                    >
                      {cat.label}
                      <span className="block text-slate-400 font-normal text-[10px]">
                        {CHANNEL_LABELS[ch]}
                      </span>
                    </th>
                  ))
                )}
                <th className="py-2 pl-2 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const disabledCriticalEmail = visibleCategories
                  .filter(
                    (c) =>
                      CRITICAL_CATEGORIES.has(c.value) &&
                      !user.preferences[`${c.value}:email`]
                  )
                  .map((c) => c.value);

                return (
                  <tr
                    key={user.userId}
                    className="border-t border-slate-100 hover:bg-slate-50/60"
                    data-testid={`row-user-${user.userId}`}
                  >
                    <td className="py-1.5 pr-3 sticky left-0 bg-white group-hover:bg-slate-50">
                      <div className="font-medium text-slate-800" data-testid={`text-username-${user.userId}`}>
                        {user.displayName}
                      </div>
                      <div className="text-slate-400 text-[10px]">{user.email}</div>
                    </td>
                    {visibleCategories.map((cat) =>
                      PREF_CHANNELS.map((ch) => {
                        const enabled = user.preferences[`${cat.value}:${ch}`] ?? (ch !== "email");
                        const isCritical = CRITICAL_CATEGORIES.has(cat.value);
                        const isEmailOff = ch === "email" && !enabled;
                        const highlight = isCritical && isEmailOff;
                        return (
                          <td
                            key={`${cat.value}:${ch}`}
                            className={`py-1.5 pr-2 text-center ${highlight ? "bg-red-50" : ""}`}
                            data-testid={`cell-${user.userId}-${cat.value}-${ch}`}
                          >
                            {enabled ? (
                              <span className="text-emerald-600 font-bold" title="På">✓</span>
                            ) : (
                              <span
                                className={highlight ? "text-red-500 font-bold" : "text-slate-300"}
                                title="Av"
                              >
                                ✗
                              </span>
                            )}
                          </td>
                        );
                      })
                    )}
                    <td className="py-1.5 pl-2">
                      <NudgeButton user={user} disabledEmailCats={disabledCriticalEmail} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-slate-400">
        Brukere uten egne innstillinger vises med system-defaults (e-post av, innboks og push på).
        Klikk «Send anbefaling» for å sende en in-app-melding til en kollega om å skru på e-post
        for kritiske kategorier.
      </p>
    </section>
  );
}
