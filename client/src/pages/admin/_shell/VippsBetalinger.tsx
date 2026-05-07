import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell, StatusPill } from "./_shell";
import { useKoblingerNav } from "./useKoblingerNav";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

interface PaymentProviderRow {
  id: string;
  frontId: string | null;
  provider: string;
  mode: "test" | "live";
  accountLabel: string | null;
  publishableKey: string | null;
  secretKeyLast4: string | null;
  webhookSecretLast4: string | null;
  config: Record<string, unknown> | null;
  markets: string[] | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface PaymentRow {
  id: string;
  orderId: string | null;
  subscriptionId: string | null;
  frontId: string | null;
  provider: string;
  status: string;
  amount: number;
  refundedAmount: number;
  currency: string;
  providerPaymentIntentId: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  createdAt: string;
}

interface FrontRow {
  id: string;
  slug: string;
  name: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

async function postJson<T>(url: string, body: unknown, method: "POST" | "DELETE" = "POST"): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: method === "DELETE" ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  return text ? (JSON.parse(text) as T) : ({} as T);
}

function formatNok(amountMinor: number, currency = "NOK"): string {
  const major = amountMinor / 100;
  return new Intl.NumberFormat("nb-NO", { style: "currency", currency, maximumFractionDigits: 2 }).format(major);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("nb-NO", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}

function statusTone(status: string): "ok" | "warn" | "crit" {
  if (status === "succeeded" || status === "paid") return "ok";
  if (status === "pending" || status === "processing" || status === "requires_action") return "warn";
  return "crit";
}

function statusLabel(status: string): string {
  switch (status) {
    case "succeeded": return t("vippsBetalinger:fullfoert");
    case "paid": return "● betalt";
    case "refunded": return "↩ refundert";
    case "partially_refunded": return "↩ delvis refundert";
    case "failed": return "! feilet";
    case "psp_failed": return "! avslag";
    case "pending": return "○ venter";
    case "requires_action": return "↻ autorisert — venter capture";
    case "cancelled": return "✕ kansellert";
    default: return status;
  }
}

interface ProviderForm {
  id: string | null;
  frontId: string;
  mode: "test" | "live";
  accountLabel: string;
  clientId: string;
  clientSecret: string;
  subscriptionKey: string;
  merchantSerialNumber: string;
  webhookSecret: string;
  markets: string;
  isActive: boolean;
}

const EMPTY_FORM: ProviderForm = {
  id: null,
  frontId: "",
  mode: "test",
  accountLabel: "",
  clientId: "",
  clientSecret: "",
  subscriptionKey: "",
  merchantSerialNumber: "",
  webhookSecret: "",
  markets: "NO,DK,FI",
  isActive: true,
};

export function VippsBetalingerPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const qc = useQueryClient();

  const providersQ = useQuery<{ ok: boolean; providers: PaymentProviderRow[] }>({
    queryKey: ["/api/admin/payment-providers", "vipps"],
    queryFn: () => fetchJson(`/api/admin/payment-providers?provider=vipps`),
  });
  const paymentsQ = useQuery<{ ok: boolean; payments: PaymentRow[] }>({
    queryKey: ["/api/admin/payments", "vipps"],
    queryFn: () => fetchJson(`/api/admin/payments?provider=vipps&limit=50`),
  });
  const frontsQ = useQuery<FrontRow[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontRow[]>(`/api/admin/fronts`).catch(() => []),
  });

  const providers = providersQ.data?.providers ?? [];
  const payments = paymentsQ.data?.payments ?? [];
  const fronts = frontsQ.data ?? [];

  const [form, setForm] = useState<ProviderForm>(EMPTY_FORM);
  const [showForm, setShowForm] = useState(false);
  // Task #262 — "Trenger handling"-filter for å isolere autoriserte
  // betalinger som venter på manuell capture.
  const [filter, setFilter] = useState<"alle" | "trenger_handling">("alle");

  const upsertM = useMutation({
    mutationFn: (data: ProviderForm) => postJson(`/api/admin/payment-providers`, {
      id: data.id ?? undefined,
      provider: "vipps",
      frontId: data.frontId || null,
      mode: data.mode,
      accountLabel: data.accountLabel || undefined,
      // Vipps bruker secretKey som clientSecret. publishableKey er ikke i bruk.
      secretKey: data.clientSecret || undefined,
      webhookSecret: data.webhookSecret || undefined,
      config: {
        clientId: data.clientId || undefined,
        subscriptionKey: data.subscriptionKey || undefined,
        merchantSerialNumber: data.merchantSerialNumber || undefined,
      },
      markets: data.markets.split(",").map((s) => s.trim()).filter(Boolean),
      isActive: data.isActive,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/payment-providers", "vipps"] });
      setForm(EMPTY_FORM);
      setShowForm(false);
    },
  });

  const deleteM = useMutation({
    mutationFn: (id: string) => postJson(`/api/admin/payment-providers/${id}`, {}, "DELETE"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/payment-providers", "vipps"] }),
  });

  // Task #262 — manuell capture av en autorisert Vipps-betaling.
  const captureM = useMutation({
    mutationFn: (paymentId: string) => postJson(`/api/admin/payments/${paymentId}/capture`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/payments", "vipps"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/payments/needs-action"] });
    },
  });

  const totals = useMemo(() => {
    const aktive = providers.filter((p) => p.isActive).length;
    const live = providers.filter((p) => p.mode === "live").length;
    const ok = payments.filter((p) => p.status === "succeeded").length;
    const refundert = payments.filter((p) => p.status === "refunded" || p.status === "partially_refunded").length;
    const totalNok = payments
      .filter((p) => p.status === "succeeded" && p.currency.toUpperCase() === "NOK")
      .reduce((acc, p) => acc + Number(p.amount) - Number(p.refundedAmount ?? 0), 0);
    const recurring = payments.filter((p) => p.subscriptionId).length;
    const trengerHandling = payments.filter((p) => p.status === "requires_action").length;
    return { aktive, live, ok, refundert, totalNok, total: providers.length, recurring, trengerHandling };
  }, [providers, payments]);

  const filteredPayments = useMemo(
    () => filter === "trenger_handling"
      ? payments.filter((p) => p.status === "requires_action")
      : payments,
    [filter, payments],
  );

  const aiItems: Parameters<typeof AiInsightRow>[0]["items"] = [];
  if (providersQ.error) {
    aiItems.push({ tone: "kritisk", label: "DATAFEIL", text: "Klarte ikke hente Vipps-konfigurasjoner.", sub: String(providersQ.error) });
  } else if (providers.length === 0) {
    aiItems.push({ tone: "advarsel", label: t("vippsBetalinger:iNGENKonfig"), text: t("vippsBetalinger:ingenVippsKontoErKonfigurert"), sub: "Opprett MSN, subscription-key og credentials i Vipps-portal og legg dem inn her." });
  } else if (totals.live === 0) {
    aiItems.push({ tone: "advarsel", label: "KUN TEST", text: t("vippsBetalinger:alleVippsKontoerErI"), sub: t("vippsBetalinger:byttTilLiveFoerLansering") });
  } else {
    aiItems.push({ tone: "mulighet", label: "AKTIV", text: `${totals.live} live-konto${totals.live === 1 ? "" : "er"} tar imot Vipps.`, sub: `${totals.recurring} recurring-charges totalt.` });
  }
  if (payments.some((p) => p.status === "failed" || p.status === "psp_failed")) {
    const n = payments.filter((p) => p.status === "failed" || p.status === "psp_failed").length;
    aiItems.push({ tone: "kritisk", label: "MISLYKKEDE", text: `${n} mislykkede Vipps-belastning${n === 1 ? "" : "er"} de siste 50.`, sub: "Mest sannsynlig avbrutt av kunde i Vipps-app." });
  }
  if (totals.trengerHandling > 0) {
    aiItems.push({
      tone: "advarsel",
      label: "VENTER CAPTURE",
      text: t("vippsBetalinger:totalstrengerHandlinAutoriserteVippsBetalingTotals", { totalstrengerHandlin: totals.trengerHandling, totalstrengerHandlin: totals.trengerHandling === 1 ? "" : "er" }),
      sub: t("vippsBetalinger:vippsTrekkerIkkePengeneFoer"),
      onClick: () => setFilter("trenger_handling"),
      testId: "ai-vipps-needs-action",
    });
  }

  return (
    <>
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[22px] font-semibold text-slate-900">Betalinger (Vipps)</div>
          <div className="text-sm text-slate-500 mt-0.5" data-testid="text-vipps-subtitle">Per-front Vipps ePayment + Recurring, transaksjonslogg og refusjon.</div>
        </div>
        <button
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
          data-testid="btn-add-vipps-account"
          onClick={() => { setForm(EMPTY_FORM); setShowForm(true); }}
        >+ Ny Vipps-konto</button>
      </div>

      <div className="grid grid-cols-5 gap-4">
        <KpiCard accent={accent} label="AKTIVE KONTOER" value={String(totals.aktive)} sub={`av ${totals.total} konfigurerte`} icon="◈" />
        <KpiCard accent={accent} label="LIVE-MODUS" value={String(totals.live)} sub={totals.live === 0 ? "kun test" : "tar imot ekte betaling"} icon="$" deltaTone={totals.live > 0 ? "up" : "down"} />
        <KpiCard accent={accent} label={t("vippsBetalinger:fULLFoeRTEBetal")} value={String(totals.ok)} sub="siste 50 transaksjoner" icon="●" />
        <KpiCard accent={accent} label="OMSETNING (NOK)" value={formatNok(totals.totalNok)} sub="netto etter refusjon" icon="↗" />
        <KpiCard
          accent={ACCENTS.amber}
          label="VENTER CAPTURE"
          value={String(totals.trengerHandling)}
          sub={totals.trengerHandling === 0 ? "ingen autoriseringer venter" : "autorisert — trenger handling"}
          icon="↻"
          deltaTone={totals.trengerHandling > 0 ? "down" : "neutral"}
          onClick={totals.trengerHandling > 0 ? () => setFilter("trenger_handling") : undefined}
          testId="kpi-vipps-needs-action"
        />
      </div>

      {aiItems.length > 0 && <AiInsightRow items={aiItems} />}

      {showForm && (
        <Card title={form.id ? t("vippsBetalinger:redigerVippsKonto") : "Ny Vipps-konto"} className="col-span-12">
          <div className="grid grid-cols-2 gap-4">
            <Field label={t("vippsBetalinger:frontLaStaaTomFor")}>
              <select
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm"
                value={form.frontId}
                onChange={(e) => setForm({ ...form, frontId: e.target.value })}
                data-testid="select-front"
              >
                <option value="">— fallback (alle fronter) —</option>
                {fronts.map((f) => (
                  <option key={f.id} value={f.id}>{f.name} ({f.slug})</option>
                ))}
              </select>
            </Field>
            <Field label="Modus">
              <div className="flex gap-2">
                {(["test", "live"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`px-3 py-1.5 text-xs font-mono tracking-wider rounded-md border ${form.mode === m ? `${accent.bg} text-white border-transparent` : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
                    onClick={() => setForm({ ...form, mode: m })}
                    data-testid={`btn-mode-${m}`}
                  >{m.toUpperCase()}</button>
                ))}
              </div>
            </Field>
            <Field label="Konto-etikett">
              <input
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm"
                value={form.accountLabel}
                onChange={(e) => setForm({ ...form, accountLabel: e.target.value })}
                placeholder="f.eks. Royal Tan AS Vipps Hovedkonto"
                data-testid="input-account-label"
              />
            </Field>
            <Field label="Merchant Serial Number (MSN)">
              <input
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.merchantSerialNumber}
                onChange={(e) => setForm({ ...form, merchantSerialNumber: e.target.value })}
                placeholder="654321"
                data-testid="input-msn"
              />
            </Field>
            <Field label="Client ID">
              <input
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.clientId}
                onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                placeholder="vipps client_id"
                data-testid="input-client-id"
              />
            </Field>
            <Field label={`Client Secret ${form.id ? t("vippsBetalinger:laStaaTomForAaBeholde") : ""}`}>
              <input
                type="password"
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.clientSecret}
                onChange={(e) => setForm({ ...form, clientSecret: e.target.value })}
                placeholder={form.id ? "•••• (uendret)" : "vipps client_secret"}
                data-testid="input-client-secret"
              />
            </Field>
            <Field label={`Subscription Key (Ocp-Apim-Subscription-Key) ${form.id ? t("vippsBetalinger:laStaaTomForAaBeholde") : ""}`}>
              <input
                type="password"
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.subscriptionKey}
                onChange={(e) => setForm({ ...form, subscriptionKey: e.target.value })}
                placeholder={form.id ? "•••• (uendret)" : "primary subscription key"}
                data-testid="input-subscription-key"
              />
            </Field>
            <Field label={`Webhook signing secret ${form.id ? t("vippsBetalinger:laStaaTomForAaBeholde") : ""}`}>
              <input
                type="password"
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.webhookSecret}
                onChange={(e) => setForm({ ...form, webhookSecret: e.target.value })}
                placeholder={form.id ? "•••• (uendret)" : "HMAC-SHA256 secret"}
                data-testid="input-webhook-secret"
              />
            </Field>
            <Field label="Markeder (kommaseparert ISO-koder)">
              <input
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.markets}
                onChange={(e) => setForm({ ...form, markets: e.target.value })}
                placeholder="NO,DK,FI"
                data-testid="input-markets"
              />
            </Field>
            <Field label="Aktiv">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  data-testid="checkbox-is-active"
                />
                <span>Konfigurasjonen er aktiv og kan brukes ved checkout.</span>
              </label>
            </Field>
          </div>
          <div className="flex items-center justify-end gap-2 mt-4 pt-3 border-t border-slate-100">
            <div className="text-[11px] font-mono tracking-wider text-slate-400 mr-auto">
              Webhook-URL: <span className="text-slate-600">/api/webhooks/vipps/{form.frontId || "default"}</span>
            </div>
            {upsertM.isError && <span className="text-[11px] text-rose-600 font-mono">{String(upsertM.error)}</span>}
            <button
              type="button"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider"
              onClick={() => { setShowForm(false); setForm(EMPTY_FORM); }}
              data-testid="btn-cancel"
            >{t("vippsBetalinger:avbryt")}</button>
            <button
              type="button"
              className={`px-3 py-1.5 text-xs ${accent.bg} text-white rounded-md font-mono tracking-wider`}
              onClick={() => upsertM.mutate(form)}
              disabled={upsertM.isPending}
              data-testid="btn-save-provider"
            >{upsertM.isPending ? t("vippsBetalinger:lAGRER") : t("vippsBetalinger:lAGRE")}</button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Vipps-kontoer"
          subtitle={providers.length === 0 ? t("vippsBetalinger:ingenKontoerKonfigurertEnnaa") : t("vippsBetalinger:providersLengthKontoer", { count: providers.length })}
          className="col-span-12"
        >
          {providersQ.isLoading && <div className="py-6 text-center text-[12px] text-slate-500">Laster …</div>}
          {!providersQ.isLoading && providers.length === 0 && (
            <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-providers">
              <div className="text-[13px] font-semibold text-slate-700">Ingen Vipps-kontoer</div>
              <div className="text-[12px] text-slate-500 mt-1">{t("vippsBetalinger:leggTilEnKontoFor")}</div>
            </div>
          )}
          {providers.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium">Etikett / front</th>
                    <th className="text-left py-2 font-medium">Modus</th>
                    <th className="text-left py-2 font-medium">MSN</th>
                    <th className="text-left py-2 font-medium">Client</th>
                    <th className="text-left py-2 font-medium">Sub-key</th>
                    <th className="text-left py-2 font-medium">Webhook</th>
                    <th className="text-left py-2 font-medium">Markeder</th>
                    <th className="text-left py-2 font-medium">Status</th>
                    <th className="text-right py-2 font-medium">Handling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {providers.map((p) => {
                    const front = fronts.find((f) => f.id === p.frontId);
                    const cfg = (p.config ?? {}) as Record<string, unknown>;
                    return (
                      <tr key={p.id} data-testid={`row-provider-${p.id}`}>
                        <td className="py-2.5">
                          <div className="font-medium text-slate-800">{p.accountLabel ?? "(uten etikett)"}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{front?.name ?? "fallback (alle fronter)"}</div>
                        </td>
                        <td className="py-2.5">
                          <span className={`text-[10px] font-mono tracking-wider px-1.5 py-0.5 rounded ${p.mode === "live" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{p.mode.toUpperCase()}</span>
                        </td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{String(cfg.merchantSerialNumber ?? "—")}</td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{String(cfg.clientId ?? "—")}</td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{cfg.subscriptionKey ? String(cfg.subscriptionKey) : "—"}</td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{p.webhookSecretLast4 ?? "—"}</td>
                        <td className="py-2.5 text-[11px] text-slate-500 font-mono">{(p.markets ?? []).join(", ") || "—"}</td>
                        <td className="py-2.5">
                          <StatusPill tone={p.isActive ? "ok" : "crit"}>{p.isActive ? "● aktiv" : "○ deaktivert"}</StatusPill>
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            className={`text-[11px] ${accent.text} font-medium hover:underline mr-3`}
                            onClick={() => {
                              setForm({
                                id: p.id,
                                frontId: p.frontId ?? "",
                                mode: p.mode,
                                accountLabel: p.accountLabel ?? "",
                                clientId: String(cfg.clientId ?? ""),
                                clientSecret: "",
                                subscriptionKey: "",
                                merchantSerialNumber: String(cfg.merchantSerialNumber ?? ""),
                                webhookSecret: "",
                                markets: (p.markets ?? []).join(","),
                                isActive: p.isActive,
                              });
                              setShowForm(true);
                            }}
                            data-testid={`btn-edit-${p.id}`}
                          >{t("vippsBetalinger:rediger")}<//button>
                          <button
                            className="text-[11px] text-rose-600 font-medium hover:underline"
                            onClick={() => {
                              if (confirm(`Slette Vipps-konfigurasjon for ${p.accountLabel ?? "denne fronten"}?`)) {
                                deleteM.mutate(p.id);
                              }
                            }}
                            data-testid={`btn-delete-${p.id}`}
                          >{t("vippsBetalinger:slett")}<//button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card
          title="Siste transaksjoner"
          subtitle={paymentsQ.isLoading ? "Laster …" : t("vippsBetalinger:filteredPaymentslengAvPaymentslengthBetalingPaymen", { filteredPaymentsleng: filteredPayments.length, paymentslength: payments.length, paymentslength1__er: payments.length === 1 ? "" : "er" })}
          className="col-span-12"
          action={
            <div className="flex gap-1" role="tablist" aria-label="Transaksjons-filter">
              {([
                { id: "alle", label: t("vippsBetalinger:alle"), count: payments.length },
                { id: "trenger_handling", label: "Trenger handling", count: totals.trengerHandling },
              ] as const).map((tab) => {
                const active = filter === tab.id;
                const isAction = tab.id === "trenger_handling";
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={`px-2.5 py-1 text-[11px] font-mono tracking-wider rounded-md border transition ${
                      active
                        ? (isAction ? "bg-amber-600 text-white border-transparent" : `${accent.bg} text-white border-transparent`)
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                    data-testid={`tab-vipps-filter-${tab.id}`}
                  >
                    {tab.label}
                    <span className={`ml-1.5 inline-block min-w-[1.25rem] text-[10px] tabular-nums px-1 rounded ${
                      active ? "bg-white/25" : (isAction && tab.count > 0 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600")
                    }`}>{tab.count}</span>
                  </button>
                );
              })}
            </div>
          }
        >
          {paymentsQ.isLoading && <div className="py-6 text-center text-[12px] text-slate-500">Laster transaksjoner …</div>}
          {!paymentsQ.isLoading && payments.length === 0 && (
            <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-payments">
              <div className="text-[13px] font-semibold text-slate-700">{t("vippsBetalinger:ingenVippsTransaksjonerEnnaa")}</div>
              <div className="text-[12px] text-slate-500 mt-1">{t("vippsBetalinger:transaksjonerDukkerOppHerEtter")}</div>
            </div>
          )}
          {!paymentsQ.isLoading && payments.length > 0 && filteredPayments.length === 0 && (
            <div className="py-8 px-4 border border-dashed border-emerald-200 rounded-md bg-emerald-50 text-center" data-testid="empty-filtered-payments">
              <div className="text-[13px] font-semibold text-emerald-800">Ingen autoriseringer venter</div>
              <div className="text-[12px] text-emerald-700 mt-1">Alle Vipps-betalinger er enten capturet, refundert eller feilet — ingen krever manuell handling.</div>
            </div>
          )}
          {filteredPayments.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium">Dato</th>
                    <th className="text-left py-2 font-medium">Reference</th>
                    <th className="text-left py-2 font-medium">Ordre / abo</th>
                    <th className="text-right py-2 font-medium">{t("vippsBetalinger:beloep")}</th>
                    <th className="text-right py-2 font-medium">Refundert</th>
                    <th className="text-left py-2 font-medium">Status</th>
                    <th className="text-left py-2 font-medium">Feil</th>
                    <th className="text-right py-2 font-medium">Handling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.map((p) => {
                    const needsAction = p.status === "requires_action";
                    const captureBusy = captureM.isPending && captureM.variables === p.id;
                    return (
                      <tr key={p.id} data-testid={`row-payment-${p.id}`} className={needsAction ? "bg-amber-50/60" : undefined}>
                        <td className="py-2.5 text-[11px] text-slate-500 whitespace-nowrap">{formatDateTime(p.createdAt)}</td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500" data-testid={`text-intent-${p.id}`}>{p.providerPaymentIntentId ?? "—"}</td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{p.orderId ? p.orderId.slice(0, 8) : (p.subscriptionId ? `sub:${p.subscriptionId.slice(0, 6)}` : "—")}</td>
                        <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-700">{formatNok(Number(p.amount), p.currency)}</td>
                        <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-500">{Number(p.refundedAmount ?? 0) > 0 ? formatNok(Number(p.refundedAmount), p.currency) : "—"}</td>
                        <td className="py-2.5"><StatusPill tone={statusTone(p.status)}>{statusLabel(p.status)}</StatusPill></td>
                        <td className="py-2.5 text-[11px] text-rose-700 font-mono">{p.failureCode ?? ""}</td>
                        <td className="py-2.5 text-right">
                          {needsAction ? (
                            <button
                              type="button"
                              className="px-2.5 py-1 text-[11px] font-mono tracking-wider rounded-md bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
                              onClick={() => {
                                if (confirm( t("vippsBetalinger:captureFormatnoknumberpamouFraVippsNaa", { formatNokNumberpamou: formatNok(Number(p.amount), p.currency) }))) {
                                  captureM.mutate(p.id);
                                }
                              }}
                              disabled={captureBusy}
                              data-testid={`btn-capture-${p.id}`}
                            >{captureBusy ? "CAPTURER…" : t("vippsBetalinger:cAPTURENaa")}</button>
                          ) : (
                            <span className="text-[11px] text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {captureM.isError && (
                <div className="mt-3 text-[11px] text-rose-700 font-mono px-2" data-testid="text-capture-error">
                  Capture feilet: {String((captureM.error as Error)?.message ?? captureM.error)}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-[10px] font-mono tracking-wider text-slate-500 uppercase mb-1">{label}</div>
      {children}
    </label>
  );
}

export default function VippsBetalinger() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Betalinger", "Vipps"]}
      pageTitle="Betalinger (Vipps)"
      pageSubtitle="Per-front Vipps ePayment + Recurring konfigurasjon, transaksjonslogg og refusjon"
      nav={useKoblingerNav("vipps")}
      accent={accent}
    >
      <VippsBetalingerPanel />
    </NerveShell>
  );
}
