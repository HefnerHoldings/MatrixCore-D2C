// Task #797 — Admin tilgangs-logg.
// Viser de siste 200 strukturerte hendelsene fra `admin_audit_log`:
// avviste tilgangsforsøk (front_mismatch, lookup-token, abandoned-cart-binding,
// superadmin-required) og vellykkede sensitive operasjoner (bulk-eksport,
// webhook-replay).
import { useMemo, useState } from "react";
import { HubTabs, ORG_HUB_TABS } from "./HubTabs";
import { NerveShell, KpiCard, Card, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { ErrorBanner, LoadingPanel, describeError, AdminEmptyState } from "./_states";
import {
  formatDateTimeNb,
  useAdminAccessLog,
  type AdminAccessEvent,
} from "@/hooks/useAdminApi";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.cyan;

const REASON_LABEL: Record<string, string> = {
  front_mismatch: "Front-mismatch",
  lookup_token_missing: "Mangler lookup-token",
  lookup_token_invalid: "Ugyldig lookup-token",
  abandoned_cart_binding_invalid: "Abandoned-cart binding",
  superadmin_required: "Krever super-admin",
  newsletter_bulk_export: "Nyhetsbrev-eksport",
  webhook_replay: "Webhook-replay",
};

function reasonLabel(reason: string): string {
  return REASON_LABEL[reason] ?? reason;
}

function severityFor(ev: AdminAccessEvent): "info" | "warn" | "crit" {
  if (ev.outcome === "denied") {
    if (ev.reason === "superadmin_required" || ev.reason === "front_mismatch") return "crit";
    return "warn";
  }
  return "info";
}

const sevLabel = { info: "Info", warn: "Advarsel", crit: "Kritisk" } as const;

export default function TilgangsLogg() {
  const { t } = useTranslation();
  const access = useAdminAccessLog(200);
  const [outcomeFilter, setOutcomeFilter] = useState<"all" | "denied" | "allowed">("all");
  const [reasonFilter, setReasonFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const events = access.data?.events ?? [];

  const reasons = useMemo(() => {
    const set = new Set<string>();
    events.forEach((e) => set.add(e.reason));
    return Array.from(set).sort();
  }, [events]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      if (outcomeFilter !== "all" && e.outcome !== outcomeFilter) return false;
      if (reasonFilter !== "all" && e.reason !== reasonFilter) return false;
      if (q) {
        const hay = `${e.endpoint} ${e.username ?? ""} ${e.ipAddress ?? ""} ${e.resourceType ?? ""} ${e.resourceId ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, outcomeFilter, reasonFilter, search]);

  const counts = useMemo(() => ({
    total: events.length,
    denied: events.filter((e) => e.outcome === "denied").length,
    allowed: events.filter((e) => e.outcome === "allowed").length,
    crit: events.filter((e) => severityFor(e) === "crit").length,
  }), [events]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Sikkerhet", "Tilgangs-logg"]}
      pageTitle={t("security.accessLog.title")}
      pageSubtitle={t("security.accessLog.subtitle")}
      nav={matrixcoreNav("tilgang-logg")}
      accent={accent}
    >
      <HubTabs activeId="tilgang-logg" tabs={ORG_HUB_TABS} />
      {access.error && (
        <ErrorBanner
          title="Kunne ikke hente tilgangs-logg"
          detail={describeError(access.error)}
          onRetry={() => access.refetch()}
        />
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="HENDELSER" value={access.isLoading ? "…" : String(counts.total)} sub="siste 200" icon="≡" />
        <KpiCard accent={accent} label="AVVIST" value={access.isLoading ? "…" : String(counts.denied)} sub="403 / 401" icon="✕" />
        <KpiCard accent={accent} label="TILLATT (SENSITIVT)" value={access.isLoading ? "…" : String(counts.allowed)} sub="eksport / replay" icon="◇" />
        <KpiCard accent={accent} label="KRITISKE" value={access.isLoading ? "…" : String(counts.crit)} sub="front-mismatch + super-admin" deltaTone="down" icon="!" />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Filter" subtitle="Begrens visning" className="col-span-3">
          <div className="space-y-4 text-sm">
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="acc-search">{t("tilgangsLogg:soek")}</label>
              <input
                id="acc-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="endpoint, IP, bruker, ressurs…"
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                data-testid="input-access-search"
              />
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block">Utfall</label>
              <div className="space-y-1">
                {(["all", "denied", "allowed"] as const).map((v) => (
                  <label key={v} className="flex items-center gap-2 text-[12px] text-slate-700" data-testid={`filter-outcome-${v}`}>
                    <input
                      type="radio"
                      name="outcome"
                      checked={outcomeFilter === v}
                      onChange={() => setOutcomeFilter(v)}
                    />
                    <span>{v === "all" ? "Alle" : v === "denied" ? "Avvist" : "Tillatt (sensitivt)"}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="acc-reason">Grunn</label>
              <select
                id="acc-reason"
                value={reasonFilter}
                onChange={(e) => setReasonFilter(e.target.value)}
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
                data-testid="select-access-reason"
              >
                <option value="all">Alle grunner</option>
                {reasons.map((r) => (
                  <option key={r} value={r}>{reasonLabel(r)}</option>
                ))}
              </select>
            </div>
          </div>
        </Card>

        <Card
          title={t("tilgangsLogg:tilgangsStroem")}
          subtitle={access.isLoading ? "Laster …" : `${filtered.length} av ${counts.total} viste`}
          className="col-span-9"
        >
          {access.isLoading && <LoadingPanel label={t("tilgangsLogg:lasterTilgangsLogg")} />}
          {!access.isLoading && filtered.length === 0 && <AdminEmptyState />}
          {!access.isLoading && filtered.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {filtered.map((e) => {
                const sev = severityFor(e);
                return (
                  <li key={e.id} className="py-3 flex items-start gap-3" data-testid={`access-row-${e.id}`}>
                    <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap w-32 mt-1">
                      {formatDateTimeNb(e.createdAt)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-sm font-medium text-slate-800" data-testid={`text-access-user-${e.id}`}>
                          {e.username ?? (e.userId ? e.userId.slice(0, 8) : "anonym")}
                        </span>
                        {e.role && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{e.role}</span>
                        )}
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${e.outcome === "denied" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`} data-testid={`badge-access-outcome-${e.id}`}>
                          {e.outcome === "denied" ? "Avvist" : "Tillatt"}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-50 text-cyan-700" data-testid={`badge-access-reason-${e.id}`}>
                          {reasonLabel(e.reason)}
                        </span>
                        <StatusPill tone={sev}>{sevLabel[sev]}</StatusPill>
                      </div>
                      <div className="text-[12px] text-slate-700 break-all">
                        <span className="font-mono text-slate-600">{e.method ?? "?"} {e.endpoint}</span>
                        {e.resourceType && (
                          <span className="text-slate-500"> · {e.resourceType}</span>
                        )}
                        {e.resourceId && (
                          <span className="text-slate-400 font-mono"> #{e.resourceId.slice(0, 12)}</span>
                        )}
                      </div>
                      {e.details && Object.keys(e.details).length > 0 && (
                        <div className="text-[11px] text-slate-500 font-mono mt-1 break-all">
                          {JSON.stringify(e.details)}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0 flex flex-col items-end gap-1">
                      <span className="text-[10px] font-mono text-slate-400" data-testid={`text-access-ip-${e.id}`}>
                        {e.ipAddress ?? "—"}
                      </span>
                      {e.frontId && (
                        <span className="text-[10px] font-mono text-slate-400">front: {e.frontId.slice(0, 8)}</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </NerveShell>
  );
}
