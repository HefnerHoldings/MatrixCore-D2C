// Task #2616 — Admin-UI for revisjon av auto-refusjoner.
// Viser auto-refusjoner som er trigget når booking/billett-utstedelse
// feilet ETTER vellykket Stripe-betaling. Drift kan filtrere på periode,
// status, tjeneste og front, se telleverk per tjeneste/event-kind, og
// hoppe rett til Stripe-dashbordet for hver intent.
import { useMemo, useState } from "react";
import {
  ACCENTS,
  Card,
  KpiCard,
  matrixcoreNav,
  NerveShell,
  StatusPill,
} from "../shared/_shell";
import { AdminEmptyState, ErrorBanner, LoadingPanel, describeError } from "../shared/_states";
import {
  formatDateTimeNb,
  useAdminBookingAutoRefunds,
  type AdminAutoRefundRow,
} from "@/hooks/useAdminApi";

const accent = ACCENTS.amber;

const STATUS_LABEL: Record<string, string> = {
  refunded: "Refundert",
  intent_cancelled: "Intent kansellert",
  not_charged: "Ikke belastet",
  stripe_error: "Stripe-feil",
  stripe_not_configured: "Stripe mangler",
};

const SERVICE_LABEL: Record<string, string> = {
  booking: "Booking",
  ticket: "Billett",
  unknown: "Ukjent",
};

function statusTone(status: string): "info" | "warn" | "crit" {
  if (status === "refunded" || status === "intent_cancelled") return "info";
  if (status === "not_charged") return "warn";
  return "crit"; // stripe_error / stripe_not_configured
}

function stripeDashboardUrl(intentId: string): string {
  // Test-mode-intent-ids starter med `pi_`, men test/live skiller seg ikke
  // i prefiks alene — vi avgjør basert på publishable-key/secret-mode i
  // backend, men her er sikrere å bruke universal-URL som lar Stripe selv
  // route brukeren til riktig modus basert på pålogget konto.
  return `https://dashboard.stripe.com/payments/${encodeURIComponent(intentId)}`;
}

function formatOreAsKr(amountOre: number | null): string {
  if (amountOre == null) return "—";
  return `${(amountOre / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr`;
}

function toIsoStart(d: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return undefined;
  return new Date(`${d}T00:00:00.000Z`).toISOString();
}
function toIsoEnd(d: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return undefined;
  return new Date(`${d}T23:59:59.999Z`).toISOString();
}

export default function AutoRefusjoner() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState<string>("all");
  const [service, setService] = useState<string>("all");
  const [frontId, setFrontId] = useState("");
  const [tenantId, setTenantId] = useState<string>("");

  const query = useAdminBookingAutoRefunds({
    from: toIsoStart(from),
    to: toIsoEnd(to),
    status: status === "all" ? undefined : status,
    service: service === "all" ? undefined : service,
    frontId: frontId || undefined,
    tenantId: tenantId || undefined,
    limit: 500,
  });

  const data = query.data;
  const rows: AdminAutoRefundRow[] = data?.rows ?? [];
  const counts = data?.counts;
  const isSuper = data?.filters.isSuper ?? false;
  const tenants = data?.tenants ?? [];

  const failedCount = useMemo(
    () =>
      (counts?.byStatus["stripe_error"] ?? 0) +
      (counts?.byStatus["stripe_not_configured"] ?? 0),
    [counts],
  );

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Drift", "Auto-refusjoner"]}
      pageTitle="Auto-refusjoner"
      pageSubtitle="Revisjon av automatiske refusjoner trigget når booking/billett-utstedelse feilet etter vellykket Stripe-betaling."
      nav={matrixcoreNav("auto-refusjoner")}
      accent={accent}
    >
      {query.error && (
        <ErrorBanner
          title="Kunne ikke hente auto-refusjoner"
          detail={describeError(query.error)}
          onRetry={() => query.refetch()}
        />
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="HENDELSER"
          value={query.isLoading ? "…" : String(counts?.total ?? 0)}
          sub="i valgt periode"
          icon="≡"
        />
        <KpiCard
          accent={accent}
          label="REFUNDERT"
          value={query.isLoading ? "…" : String(counts?.byStatus["refunded"] ?? 0)}
          sub="vellykket"
          icon="↺"
        />
        <KpiCard
          accent={accent}
          label="INTENT KANSELLERT"
          value={query.isLoading ? "…" : String(counts?.byStatus["intent_cancelled"] ?? 0)}
          sub="uncaptured hold"
          icon="✕"
        />
        <KpiCard
          accent={accent}
          label="KREVER MANUELL"
          value={query.isLoading ? "…" : String(failedCount)}
          sub="stripe-feil / mangler"
          deltaTone={failedCount > 0 ? "down" : undefined}
          icon="!"
        />
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card title="Filter" subtitle="Begrens visning" className="col-span-3">
          <div className="space-y-4 text-sm">
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="ar-from">
                Fra (YYYY-MM-DD)
              </label>
              <input
                id="ar-from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
                data-testid="input-autorefund-from"
              />
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="ar-to">
                Til (YYYY-MM-DD)
              </label>
              <input
                id="ar-to"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
                data-testid="input-autorefund-to"
              />
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="ar-status">
                Status
              </label>
              <select
                id="ar-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
                data-testid="select-autorefund-status"
              >
                <option value="all">Alle statuser</option>
                {Object.entries(STATUS_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="ar-service">
                Tjeneste
              </label>
              <select
                id="ar-service"
                value={service}
                onChange={(e) => setService(e.target.value)}
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
                data-testid="select-autorefund-service"
              >
                <option value="all">Alle tjenester</option>
                <option value="booking">Booking</option>
                <option value="ticket">Billett</option>
                <option value="unknown">Ukjent</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="ar-front">
                Front-ID
              </label>
              <input
                id="ar-front"
                type="text"
                value={frontId}
                onChange={(e) => setFrontId(e.target.value)}
                placeholder="f.eks. royal-tan"
                className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 font-mono"
                data-testid="input-autorefund-front"
              />
            </div>
            {isSuper && (
              <div>
                <label className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5 block" htmlFor="ar-tenant">
                  Tenant
                </label>
                <select
                  id="ar-tenant"
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
                  data-testid="select-autorefund-tenant"
                >
                  <option value="">Alle tenants</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </Card>

        <Card
          title="Topp 10 — Tjenester/events som feiler mest"
          subtitle="i valgt periode"
          className="col-span-9"
        >
          {query.isLoading && <LoadingPanel label="Laster …" />}
          {!query.isLoading && (counts?.byResource.length ?? 0) === 0 && (
            <AdminEmptyState />
          )}
          {!query.isLoading && counts && counts.byResource.length > 0 && (
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12px]">
              {counts.byResource.slice(0, 10).map((r) => (
                <div
                  key={`${r.service}-${r.resourceId}`}
                  className="flex items-center justify-between border-b border-slate-100 py-1.5"
                  data-testid={`resource-count-${r.resourceId}`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 mr-2">
                      {SERVICE_LABEL[r.service] ?? r.service}
                    </span>
                    <span className="text-slate-700">{r.name}</span>
                  </div>
                  <span className="font-mono font-semibold text-slate-800 ml-3">
                    {r.count}
                  </span>
                </div>
              ))}
            </div>
          )}
          {counts && Object.keys(counts.byEventKind).length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-100">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Per event-kind</div>
              <div className="flex gap-2 flex-wrap">
                {Object.entries(counts.byEventKind).map(([k, v]) => (
                  <span
                    key={k}
                    className="text-[11px] px-2 py-1 rounded bg-amber-50 text-amber-800 font-mono"
                    data-testid={`eventkind-count-${k}`}
                  >
                    {k}: {v}
                  </span>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      <Card
        title="Auto-refusjons-strøm"
        subtitle={query.isLoading ? "Laster …" : `${rows.length} hendelser`}
      >
        {query.isLoading && <LoadingPanel label="Laster auto-refusjoner …" />}
        {!query.isLoading && rows.length === 0 && <AdminEmptyState />}
        {!query.isLoading && rows.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => {
              const tone = statusTone(r.refundStatus);
              return (
                <li
                  key={r.id}
                  className="py-3 flex items-start gap-3"
                  data-testid={`autorefund-row-${r.id}`}
                >
                  <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap w-32 mt-1">
                    {formatDateTimeNb(r.createdAt)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {SERVICE_LABEL[r.service] ?? r.service}
                      </span>
                      <StatusPill tone={tone}>
                        {STATUS_LABEL[r.refundStatus] ?? r.refundStatus}
                      </StatusPill>
                      {r.refunded ? (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700"
                          data-testid={`badge-autorefund-refunded-${r.id}`}
                        >
                          Refundert
                        </span>
                      ) : (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700"
                          data-testid={`badge-autorefund-failed-${r.id}`}
                        >
                          Krever oppfølging
                        </span>
                      )}
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-mono">
                        {r.eventKind}
                      </span>
                    </div>
                    <div className="text-[12px] text-slate-700 break-all">
                      <span className="font-medium">
                        {r.resourceName ?? r.resourceId ?? "—"}
                      </span>
                      <span className="text-slate-500"> · {formatOreAsKr(r.amountOre)}</span>
                      {r.intentStatus && (
                        <span className="text-slate-400"> · intent: {r.intentStatus}</span>
                      )}
                    </div>
                    {r.originalError && (
                      <div className="text-[11px] text-rose-700 font-mono mt-1 break-all">
                        Original feil: {r.originalError}
                      </div>
                    )}
                    {r.refundError && (
                      <div className="text-[11px] text-rose-800 font-mono mt-1 break-all">
                        Refund-feil: {r.refundError}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400 font-mono mt-1 break-all flex gap-3 flex-wrap">
                      <a
                        href={stripeDashboardUrl(r.stripePaymentIntentId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-cyan-700 hover:underline"
                        data-testid={`link-stripe-${r.id}`}
                      >
                        {r.stripePaymentIntentId} ↗
                      </a>
                      {r.refundId && <span>refund: {r.refundId}</span>}
                      {r.frontId && <span>front: {r.frontId}</span>}
                      {r.tenantId && <span>tenant: {r.tenantId.slice(0, 8)}</span>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </NerveShell>
  );
}
