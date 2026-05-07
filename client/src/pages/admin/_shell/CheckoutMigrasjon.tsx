// Task #753 — Admin-flate for checkout-migrasjon (helse + roll-back).
import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, ACCENTS, matrixcoreNav } from "./_shell";
import { LoadingPanel, ErrorBanner, describeError } from "./_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.amber;

type CheckoutProvider = "vipps_checkout" | "kustom";

interface KustomWebhookStat {
  lastReceivedAt: string | null;
  lastEventType: string | null;
  received24h: number;
  signatureFails24h: number;
}

interface FrontHealth {
  id: string;
  slug: string;
  name: string;
  isActive: boolean;
  isDefault: boolean;
  provider: CheckoutProvider;
  providerLabel: string;
  lastSuccessAt: string | null;
  lastSuccessProvider: string | null;
  ageHours: number | null;
  health: "ok" | "warn" | "crit" | "unknown";
  recentOrders: Array<{ paymentMethod: string | null; count: number; lastAt: string | null }>;
  kustomWebhook: KustomWebhookStat;
}

interface HealthResponse {
  ok: boolean;
  summary: {
    total: number;
    onKustom: number;
    onVipps: number;
    crit: number;
    warn: number;
    kustomWebhook: KustomWebhookStat;
  };
  fronts: FrontHealth[];
  providers: CheckoutProvider[];
}

const HEALTH_PILL: Record<FrontHealth["health"], { label: string; cls: string }> = {
  ok:      { label: "OK",       cls: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  warn:    { label: "Treig",    cls: "bg-amber-100 text-amber-800 border-amber-300" },
  crit:    { label: t("checkoutMigrasjon:doed"),      cls: "bg-red-100 text-red-800 border-red-300" },
  unknown: { label: "Ukjent",   cls: "bg-stone-100 text-stone-700 border-stone-300" },
};

function formatRel(iso: string | null): string {
  if (!iso) return "aldri";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const min = Math.floor(ms / 60_000);
  if (min < 1) return t("checkoutMigrasjon:akkuratNaa");
  if (min < 60) return `${min} min siden`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} t siden`;
  const d = Math.floor(h / 24);
  return `${d} d siden`;
}

export default function CheckoutMigrasjon() {
  const qc = useQueryClient();
  const { toast } = useToast();

  const health = useQuery<HealthResponse>({
    queryKey: ["/api/admin/checkout-migration/health"],
    queryFn: () => fetchJson<HealthResponse>("/api/admin/checkout-migration/health"),
    refetchInterval: 30_000,
  });

  const setProvider = useMutation({
    mutationFn: async (vars: { frontId: string; provider: CheckoutProvider }) => {
      const r = await apiRequest("POST", `/api/admin/checkout-migration/fronts/${vars.frontId}/provider`, {
        provider: vars.provider,
      });
      return r.json();
    },
    onSuccess: (_d, vars) => {
      toast({
        title: vars.provider === "kustom" ? "Migrert til Kustom" : t("checkoutMigrasjon:rulletTilbakeTilVipps"),
        description: t("checkoutMigrasjon:endringenTrerIKraftUmiddelbart"),
      });
      qc.invalidateQueries({ queryKey: ["/api/admin/checkout-migration/health"] });
    },
    onError: (err) => toast({ title: "Kunne ikke bytte", description: describeError(err), variant: "destructive" }),
  });

  const sorted = useMemo(() => {
    const rows = health.data?.fronts ?? [];
    const order: Record<FrontHealth["health"], number> = { crit: 0, warn: 1, ok: 2, unknown: 3 };
    return [...rows].sort((a, b) => order[a.health] - order[b.health] || a.name.localeCompare(b.name));
  }, [health.data]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="MatrixCORE"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Checkout-migrasjon"]}
      pageTitle="Checkout-migrasjon"
      pageSubtitle="Vipps Checkout → Kustom (tvunget Q2-Q4 2026)"
      accent={accent}
      nav={matrixcoreNav("checkout-migrasjon")}
    >
      <div className="space-y-4 p-4">
        <header className="border border-stone-300 bg-white p-4">
          <h1 className="text-lg font-semibold tracking-tight" data-testid="text-page-title">
            Vipps Checkout → Kustom-migrasjon
          </h1>
          <p className="mt-1 text-[12px] text-stone-600 max-w-3xl">
            Vipps MobilePay solgte sitt Checkout-produkt til svenske Kustom i 2026. Eksisterende
            {t("checkoutMigrasjon:vippsCheckoutFronterMaaFlyttes")}
            {t("checkoutMigrasjon:avGangenOvervaakSisteVellykkede")}
            bryter hvis Kustom-flyten feiler. Vipps Recurring (abo-uttrekk) er <strong>ikke</strong>{" "}
            {t("checkoutMigrasjon:beroertOgFortsetterParallelt")}
          </p>
        </header>

        {health.isLoading && <LoadingPanel label={t("checkoutMigrasjon:lasterCheckoutStatus")} />}
        {health.error && <ErrorBanner title="Kunne ikke hente status" detail={describeError(health.error)} />}

        {health.data && (
          <>
            <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <SummaryTile label="Totalt fronter" value={health.data.summary.total} />
              <SummaryTile label={t("checkoutMigrasjon:paaKustom")} value={health.data.summary.onKustom} tone="ok" testId="kpi-on-kustom" />
              <SummaryTile label={t("checkoutMigrasjon:paaVippsCheckout")} value={health.data.summary.onVipps} tone="legacy" testId="kpi-on-vipps" />
              <SummaryTile label="Treig (24-72t)" value={health.data.summary.warn} tone="warn" testId="kpi-warn" />
              <SummaryTile label={t("checkoutMigrasjon:doed72t")} value={health.data.summary.crit} tone="crit" testId="kpi-crit" />
            </section>

            <KustomWebhookPanel stat={health.data.summary.kustomWebhook} />

            <section className="border border-stone-300 bg-white">
              <div className="border-b border-stone-300 px-3 py-2 text-[11px] uppercase tracking-wider text-stone-600">
                Per-front status
              </div>
              {sorted.length === 0 ? (
                <div className="p-6 text-center text-stone-500">Ingen fronter konfigurert.</div>
              ) : (
                <table className="w-full text-[12px]">
                  <thead className="border-b border-stone-300 bg-stone-50 text-left text-[10px] uppercase tracking-wider text-stone-600">
                    <tr>
                      <th className="px-3 py-2">Front</th>
                      <th className="px-3 py-2">{t("checkoutMigrasjon:leverandoer")}</th>
                      <th className="px-3 py-2">Helse</th>
                      <th className="px-3 py-2">Siste suksess</th>
                      <th className="px-3 py-2">Ordre 24t</th>
                      <th className="px-3 py-2 text-right">{t("checkoutMigrasjon:byttLeverandoer")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((f) => {
                      const pill = HEALTH_PILL[f.health];
                      const totalRecent = f.recentOrders.reduce((acc, r) => acc + r.count, 0);
                      const target: CheckoutProvider = f.provider === "kustom" ? "vipps_checkout" : "kustom";
                      const targetLabel = target === "kustom" ? "→ Kustom" : t("checkoutMigrasjon:tilbakeTilVipps");
                      return (
                        <tr key={f.id} className="border-b border-stone-200" data-testid={`row-front-${f.slug}`}>
                          <td className="px-3 py-2">
                            <div className="font-medium text-stone-900" data-testid={`text-front-name-${f.slug}`}>{f.name}</div>
                            <div className="text-[10px] text-stone-500">
                              {f.slug}
                              {f.isDefault && <span className="ml-2 rounded bg-stone-200 px-1 text-[9px] uppercase">default</span>}
                              {!f.isActive && <span className="ml-2 rounded bg-stone-200 px-1 text-[9px] uppercase text-stone-500">inaktiv</span>}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-block rounded border px-2 py-0.5 text-[10px] uppercase tracking-wider ${
                                f.provider === "kustom"
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                  : "border-stone-300 bg-stone-50 text-stone-700"
                              }`}
                              data-testid={`status-provider-${f.slug}`}
                            >
                              {f.providerLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`inline-block rounded border px-2 py-0.5 text-[10px] uppercase tracking-wider ${pill.cls}`} data-testid={`status-health-${f.slug}`}>
                              {pill.label}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-stone-700" data-testid={`text-last-success-${f.slug}`}>
                            <div>{formatRel(f.lastSuccessAt)}</div>
                            {f.lastSuccessProvider && (
                              <div className="text-[10px] text-stone-500">via {f.lastSuccessProvider}</div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-stone-700" data-testid={`text-recent-orders-${f.slug}`}>
                            {totalRecent === 0 ? <span className="text-stone-400">—</span> : `${totalRecent}`}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              disabled={setProvider.isPending}
                              onClick={() => {
                                if (
                                  target === "vipps_checkout" &&
                                  !window.confirm(
  t("checkoutMigrasjon:rullFnameTilbakeTilVipps", { fname: f.name }),
                                  )
                                ) return;
                                setProvider.mutate({ frontId: f.id, provider: target });
                              }}
                              className={`px-2 py-1 text-[11px] border ${
                                target === "kustom"
                                  ? "border-emerald-400 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                  : "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100"
                              } disabled:opacity-50`}
                              data-testid={`button-switch-${f.slug}`}
                            >
                              {targetLabel}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>

            <footer className="border border-stone-300 bg-stone-50 p-3 text-[11px] text-stone-600">
              <div className="font-semibold text-stone-700">Roll-back-strategi</div>
              <div className="mt-1">
                {t("checkoutMigrasjon:bryterenOverEndrerKun")} <code>fronts.checkout_provider</code>. {t("checkoutMigrasjon:nesteCheckoutOekt")}
                plukker opp endringen via <code>resolveCheckoutProvider()</code> uten redeploy. Hvis
                Kustom-flyten feiler under utrulling, klikk <em>{t("checkoutMigrasjon:tilbakeTilVipps2")}</em> — fronten
                {t("checkoutMigrasjon:gaarUmiddelbartTilbakeTilLegacy")}
                {t("checkoutMigrasjon:fullfoeresInnenQ32026For")}
              </div>
            </footer>
          </>
        )}
      </div>
    </NerveShell>
  );
}

function KustomWebhookPanel({ stat }: { stat: KustomWebhookStat }) {
  const failHigh = stat.signatureFails24h > 0;
  return (
    <section
      className="border border-stone-300 bg-white"
      data-testid="section-kustom-webhook-status"
    >
      <div className="flex items-center justify-between border-b border-stone-300 px-3 py-2">
        <div className="text-[11px] uppercase tracking-wider text-stone-600">
          Kustom webhook-helsesjekk (siste 24t)
        </div>
        <div className="text-[10px] text-stone-500">
          Oppdaterer hvert 30. sekund
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 p-3 md:grid-cols-3">
        <div className="border border-stone-200 bg-stone-50 p-3" data-testid="tile-kustom-last-received">
          <div className="text-[10px] uppercase tracking-wider text-stone-500">
            Sist mottatt webhook
          </div>
          <div className="mt-1 text-sm font-semibold text-stone-900" data-testid="text-kustom-last-received">
            {formatRel(stat.lastReceivedAt)}
          </div>
          <div className="text-[11px] text-stone-600" data-testid="text-kustom-last-event-type">
            {stat.lastEventType ?? <span className="text-stone-400">— ingen event registrert</span>}
          </div>
        </div>
        <div className="border border-stone-200 bg-stone-50 p-3" data-testid="tile-kustom-received-24h">
          <div className="text-[10px] uppercase tracking-wider text-stone-500">
            Webhooks mottatt
          </div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-stone-900" data-testid="text-kustom-received-count">
            {stat.received24h}
          </div>
          <div className="text-[11px] text-stone-500">eventer godkjent og logget</div>
        </div>
        <div
          className={`border p-3 ${
            failHigh
              ? "border-red-300 bg-red-50 text-red-900"
              : "border-stone-200 bg-stone-50 text-stone-900"
          }`}
          data-testid="tile-kustom-signature-fails-24h"
        >
          <div className={`text-[10px] uppercase tracking-wider ${failHigh ? "text-red-700" : "text-stone-500"}`}>
            401 signaturfeil
          </div>
          <div className="mt-1 text-2xl font-semibold tabular-nums" data-testid="text-kustom-signature-fails">
            {stat.signatureFails24h}
          </div>
          <div className={`text-[11px] ${failHigh ? "text-red-700" : "text-stone-500"}`}>
            {failHigh
              ? "Sjekk at Kustom bruker riktig secret"
              : "ingen avviste signaturer"}
          </div>
        </div>
      </div>
    </section>
  );
}

function SummaryTile({
  label,
  value,
  tone = "neutral",
  testId,
}: {
  label: string;
  value: number;
  tone?: "neutral" | "ok" | "warn" | "crit" | "legacy";
  testId?: string;
}) {
  const cls =
    tone === "ok"
      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
      : tone === "warn"
        ? "border-amber-300 bg-amber-50 text-amber-900"
        : tone === "crit"
          ? "border-red-300 bg-red-50 text-red-900"
          : tone === "legacy"
            ? "border-stone-400 bg-stone-100 text-stone-800"
            : "border-stone-300 bg-white text-stone-900";
  return (
    <div className={`border p-3 ${cls}`} data-testid={testId}>
      <div className="text-[10px] uppercase tracking-wider opacity-70">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}
