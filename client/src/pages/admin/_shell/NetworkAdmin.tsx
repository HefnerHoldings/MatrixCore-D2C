// Task #480 — Network-admin (super-admin oversikt over alle fronter).
// Viser KPIer (ordre/omsetning siste 30 dager, antall kunder, antall admins),
// helse-status og sist-innlogget-bruker per front. Henter data via
// /api/admin/network/fronts.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, KpiCard, NerveShell, StatusPill, matrixcoreNav } from "./_shell";
import { useAdminMe } from "@/hooks/useAdminMe";
import { AdminEmptyState } from "./_states";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

type NetworkFront = {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  primaryColor: string | null;
  logoUrl: string | null;
  isDefault: boolean;
  isActive: boolean;
  health: "ok" | "warn" | "down";
  kpi: {
    orders30d: number;
    revenue30d: number;
    customersTotal: number;
    adminCount: number;
    subscriptionsActive: number;
    subscriptionsTotal: number;
    paymentFailures30d: number;
    openDisputes: number;
  };
  lastLogin: { email: string; displayName: string | null; at: string | null } | null;
};

type NetworkResponse = { fronts: NetworkFront[] };

const HEALTH_PILL: Record<NetworkFront["health"], "ok" | "warn" | "info"> = {
  ok: "ok",
  warn: "warn",
  down: "warn",
};

const HEALTH_LABEL: Record<NetworkFront["health"], string> = {
  ok: "Sunn",
  warn: "Trenger ettersyn",
  down: "Inaktiv",
};

function formatNok(v: number): string {
  if (!Number.isFinite(v)) return "0";
  return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(v);
}

function formatDate(iso: string | null): string {
  if (!iso) return "Aldri";
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat("nb-NO", { dateStyle: "short", timeStyle: "short" }).format(d);
  } catch {
    return "—";
  }
}

export default function NetworkAdmin() {
  const { t } = useTranslation();
  const me = useAdminMe();
  const isSuperAdmin = me.user?.role === "superadmin";
  const queryClient = useQueryClient();

  const { data, isLoading, error } = useQuery<NetworkResponse>({
    queryKey: ["/api/admin/network/fronts"],
    enabled: isSuperAdmin,
    staleTime: 30_000,
  });

  // Task #480 — hurtig-bytte aktiv front direkte fra network-tabellen.
  const switchMutation = useMutation<void, Error, string>({
    mutationFn: async (frontId: string) => {
      const res = await fetch("/api/admin/me/active-front", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frontId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || "Kunne ikke bytte aktiv front");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/me"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/me/fronts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/network/fronts"] });
    },
  });
  const activeFrontId = me.user?.frontId ?? null;

  const fronts = data?.fronts ?? [];
  const totals = useMemo(() => {
    return fronts.reduce(
      (acc, f) => {
        acc.fronts++;
        acc.orders += f.kpi.orders30d;
        acc.revenue += f.kpi.revenue30d;
        acc.customers += f.kpi.customersTotal;
        acc.admins += f.kpi.adminCount;
        acc.subscriptions += f.kpi.subscriptionsActive;
        acc.failures += f.kpi.paymentFailures30d;
        acc.disputes += f.kpi.openDisputes;
        if (f.health === "ok") acc.ok++;
        else if (f.health === "warn") acc.warn++;
        else acc.down++;
        return acc;
      },
      { fronts: 0, orders: 0, revenue: 0, customers: 0, admins: 0, subscriptions: 0, failures: 0, disputes: 0, ok: 0, warn: 0, down: 0 },
    );
  }, [fronts]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Multi-front", "Nettverk-admin"]}
      pageTitle="Nettverk-admin"
      pageSubtitle={"Oversikt over alle fronter — KPIer, helse og sist-innlogget per front"}
      nav={matrixcoreNav("network")}
      accent={accent}
    >
      {!isSuperAdmin && (
        <Card>
          <div className="px-4 py-6 text-center" data-testid="text-network-no-access">
            <div className="text-[12px] text-zinc-300 font-medium mb-1">Kun for super-admin</div>
            <div className="text-[11px] text-zinc-500">{"Du må ha super-admin-rolle for å se nettverks-oversikten."}</div>
          </div>
        </Card>
      )}

      {isSuperAdmin && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4" data-testid="grid-network-kpis">
            <KpiCard label="Fronter totalt" value={String(totals.fronts)} sub={`${totals.ok} sunne · ${totals.warn} ettersyn · ${totals.down} inaktive`} accent={accent} />
            <KpiCard label="Ordre siste 30 dager" value={formatNok(totals.orders)} sub={ t("networkAdmin.formatNoktotalsfailuFeilet", { formatNoktotalsfailu: formatNok(totals.failures) })} accent={accent} />
            <KpiCard label="Omsetning 30 dager" value={`${formatNok(totals.revenue)} kr`} sub="Brutto orderValue" accent={accent} />
            <KpiCard label={"Aktive abonnementer"} value={String(totals.subscriptions)} sub={t("networkAdmin.totalsdisputesAapneDisputer", { totalsdisputes: totals.disputes })} accent={accent} />
          </div>

          <Card>
            <div className="px-4 pt-4 pb-2 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono tracking-[0.2em] text-zinc-500 uppercase">Fronter</div>
                <div className="text-[13px] text-zinc-200 font-medium mt-0.5">Per-front KPIer og helse</div>
              </div>
              <div className="text-[10px] font-mono text-zinc-500">{fronts.length} fronter</div>
            </div>

            {isLoading && (
              <div className="px-4 py-8 text-center text-[11px] text-zinc-500" data-testid="text-network-loading">
                Laster fronter…
              </div>
            )}
            {error && (
              <div className="px-4 py-8 text-center text-[11px] text-red-400" data-testid="text-network-error">
                Kunne ikke hente nettverks-data: {String((error as Error).message ?? error)}
              </div>
            )}
            {!isLoading && !error && fronts.length === 0 && (
              <AdminEmptyState />
            )}

            {fronts.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead className="border-y border-white/5">
                    <tr className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      <th className="text-left px-4 py-2">Front</th>
                      <th className="text-left px-3 py-2">Helse</th>
                      <th className="text-right px-3 py-2">Ordre 30d</th>
                      <th className="text-right px-3 py-2">Omsetning 30d</th>
                      <th className="text-right px-3 py-2">{"Kunder"}</th>
                      <th className="text-right px-3 py-2">Admins</th>
                      <th className="text-left px-3 py-2">Sist innlogget</th>
                      <th className="text-right px-3 py-2">Handling</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fronts.map((f) => (
                      <tr
                        key={f.id}
                        className="border-b border-white/[0.04] hover:bg-white/[0.02]"
                        data-testid={`row-network-front-${f.slug}`}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div
                              className="w-7 h-7 rounded-md grid place-items-center text-[10px] font-bold text-white shrink-0"
                              style={{ background: f.primaryColor || "#6366F1" }}
                              aria-hidden="true"
                            >
                              {(f.name.match(/\b[A-ZÆØÅ]/g) || [f.name[0] ?? "?"]).join("").slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[12px] text-zinc-200 font-medium flex items-center gap-2 truncate">
                                <span data-testid={`text-front-name-${f.slug}`}>{f.name}</span>
                                {f.isDefault && (
                                  <span className="text-[8px] font-mono uppercase tracking-wider px-1 rounded bg-emerald-500/15 text-emerald-300">
                                    Default
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-mono text-zinc-500 truncate">{f.domain || f.slug}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <StatusPill tone={HEALTH_PILL[f.health]}>{HEALTH_LABEL[f.health]}</StatusPill>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-zinc-200" data-testid={`text-orders-${f.slug}`}>{formatNok(f.kpi.orders30d)}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-zinc-200" data-testid={`text-revenue-${f.slug}`}>{formatNok(f.kpi.revenue30d)} kr</td>
                        <td className="px-3 py-3 text-right tabular-nums text-zinc-300">{formatNok(f.kpi.customersTotal)}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-zinc-300">{f.kpi.adminCount}</td>
                        <td className="px-3 py-3 text-zinc-400">
                          {f.lastLogin ? (
                            <div className="leading-tight">
                              <div className="text-zinc-300 truncate">{f.lastLogin.displayName || f.lastLogin.email}</div>
                              <div className="text-[10px] font-mono text-zinc-500">{formatDate(f.lastLogin.at)}</div>
                            </div>
                          ) : (
                            <span className="text-zinc-600">Aldri</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {activeFrontId === f.id ? (
                            <span
                              className="inline-block text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded bg-emerald-500/15 text-emerald-300"
                              data-testid={`badge-active-${f.slug}`}
                            >
                              Aktiv
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => switchMutation.mutate(f.id)}
                              disabled={switchMutation.isPending || !f.isActive}
                              className="text-[11px] px-2 py-1 rounded border border-white/10 text-zinc-200 hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed"
                              data-testid={`btn-switch-front-${f.slug}`}
                            >
                              {switchMutation.isPending && switchMutation.variables === f.id ? "Bytter…" : "Bytt aktiv"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </NerveShell>
  );
}
