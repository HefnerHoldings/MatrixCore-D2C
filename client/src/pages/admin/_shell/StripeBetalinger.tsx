import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell, StatusPill } from "./_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import { AdminEmptyState } from "./_states";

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
    case "succeeded": return t("stripeBetalinger:fullfoert");
    case "paid": return "● betalt";
    case "refunded": return "↩ refundert";
    case "partially_refunded": return "↩ delvis refundert";
    case "failed": return "! feilet";
    case "psp_failed": return "! avslag";
    case "pending": return "○ venter";
    case "processing": return "↻ behandles";
    // Task #262: Stripe 3DS / requires_capture deler samme intern-status
    // som Vipps AUTHORIZED — vis tydelig at admin må ta et valg.
    case "requires_action": return "↻ autorisert — venter capture";
    default: return status;
  }
}

interface ProviderForm {
  id: string | null;
  frontId: string;
  mode: "test" | "live";
  accountLabel: string;
  publishableKey: string;
  secretKey: string;
  webhookSecret: string;
  markets: string;
  isActive: boolean;
}

const EMPTY_FORM: ProviderForm = {
  id: null,
  frontId: "",
  mode: "test",
  accountLabel: "",
  publishableKey: "",
  secretKey: "",
  webhookSecret: "",
  markets: "NO,SE,DK",
  isActive: true,
};

export function StripeBetalingerPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const qc = useQueryClient();

  const providersQ = useQuery<{ ok: boolean; providers: PaymentProviderRow[] }>({
    queryKey: ["/api/admin/payment-providers", "stripe"],
    queryFn: () => fetchJson(`/api/admin/payment-providers?provider=stripe`),
  });
  const paymentsQ = useQuery<{ ok: boolean; payments: PaymentRow[] }>({
    queryKey: ["/api/admin/payments", "stripe"],
    queryFn: () => fetchJson(`/api/admin/payments?provider=stripe&limit=50`),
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

  // Optimistic upsert: cancelQueries + snapshot/rollback for race-trygghet.
  const upsertM = useMutation<
    unknown,
    unknown,
    ProviderForm,
    { previous: { ok: boolean; providers: PaymentProviderRow[] } | undefined }
  >({
    mutationFn: (data: ProviderForm) => postJson(`/api/admin/payment-providers`, {
      id: data.id ?? undefined,
      provider: "stripe",
      frontId: data.frontId || null,
      mode: data.mode,
      accountLabel: data.accountLabel || undefined,
      publishableKey: data.publishableKey || undefined,
      secretKey: data.secretKey || undefined,
      webhookSecret: data.webhookSecret || undefined,
      markets: data.markets.split(",").map((s) => s.trim()).filter(Boolean),
      isActive: data.isActive,
    }),
    onMutate: async (data) => {
      await qc.cancelQueries({ queryKey: ["/api/admin/payment-providers", "stripe"] });
      const previous = qc.getQueryData<{ ok: boolean; providers: PaymentProviderRow[] }>(["/api/admin/payment-providers", "stripe"]);
      if (previous && data.id) {
        // Optimistic toggle: speil isActive/mode/markets på den valgte raden
        // umiddelbart slik at ny rask klikk ikke ser stale verdi.
        qc.setQueryData<{ ok: boolean; providers: PaymentProviderRow[] }>(["/api/admin/payment-providers", "stripe"], {
          ...previous,
          providers: previous.providers.map((p) => p.id === data.id ? {
            ...p,
            isActive: data.isActive,
            mode: data.mode,
            accountLabel: data.accountLabel || p.accountLabel,
            markets: data.markets.split(",").map((s) => s.trim()).filter(Boolean),
          } : p),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        qc.setQueryData(["/api/admin/payment-providers", "stripe"], ctx.previous);
      }
    },
    onSuccess: () => {
      setForm(EMPTY_FORM);
      setShowForm(false);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/payment-providers", "stripe"] });
    },
  });

  const deleteM = useMutation<
    unknown,
    unknown,
    string,
    { previous: { ok: boolean; providers: PaymentProviderRow[] } | undefined }
  >({
    mutationFn: (id: string) => postJson(`/api/admin/payment-providers/${id}`, {}, "DELETE"),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["/api/admin/payment-providers", "stripe"] });
      const previous = qc.getQueryData<{ ok: boolean; providers: PaymentProviderRow[] }>(["/api/admin/payment-providers", "stripe"]);
      if (previous) {
        qc.setQueryData<{ ok: boolean; providers: PaymentProviderRow[] }>(["/api/admin/payment-providers", "stripe"], {
          ...previous,
          providers: previous.providers.filter((p) => p.id !== id),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        qc.setQueryData(["/api/admin/payment-providers", "stripe"], ctx.previous);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/payment-providers", "stripe"] });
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
    return { aktive, live, ok, refundert, totalNok, total: providers.length };
  }, [providers, payments]);

  const aiItems: Parameters<typeof AiInsightRow>[0]["items"] = [];
  if (providersQ.error) {
    aiItems.push({ tone: "kritisk", label: "DATAFEIL", text: "Klarte ikke hente Stripe-konfigurasjoner.", sub: String(providersQ.error) });
  } else if (providers.length === 0) {
    aiItems.push({ tone: "advarsel", label: t("stripeBetalinger:iNGENKonfig"), text: t("stripeBetalinger:ingenStripeKontoErKonfigurert"), sub: t("stripeBetalinger:leggTilEnKontoUnder") });
  } else if (totals.live === 0) {
    aiItems.push({ tone: "advarsel", label: "KUN TEST", text: t("stripeBetalinger:alleStripeKonfigurasjonerErI"), sub: t("stripeBetalinger:byttTilLiveModusFoer") });
  } else {
    aiItems.push({ tone: "mulighet", label: "AKTIV", text: t("stripeBetalinger:totalsLiveLiveKontoerTarImotBetaling", { count: totals.live }), sub: t("stripeBetalinger:webhookLeveranserOvaarvaakes") });
  }
  if (payments.some((p) => p.status === "failed" || p.status === "psp_failed")) {
    const n = payments.filter((p) => p.status === "failed" || p.status === "psp_failed").length;
    aiItems.push({ tone: "kritisk", label: "MISLYKKEDE", text: t("stripeBetalinger:nMislykkededeBetalingerDeSiste50", { n }), sub: t("stripeBetalinger:sjekkFeilkoderITabellen") });
  }

  return (
    <>
      {embedded ? (
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[22px] font-semibold text-slate-900">Betalinger (Stripe)</div>
            <div className="text-sm text-slate-500 mt-0.5" data-testid="text-stripe-subtitle">Konfigurasjon, transaksjoner og refusjoner per front.</div>
          </div>
          <button
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-add-stripe-account"
            onClick={() => { setForm(EMPTY_FORM); setShowForm(true); }}
          >+ Ny Stripe-konto</button>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[22px] font-semibold text-slate-900">Betalinger (Stripe)</div>
            <div className="text-sm text-slate-500 mt-0.5" data-testid="text-stripe-subtitle">Konfigurasjon, transaksjoner og refusjoner per front.</div>
          </div>
          <button
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-add-stripe-account"
            onClick={() => { setForm(EMPTY_FORM); setShowForm(true); }}
          >+ Ny Stripe-konto</button>
        </div>
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE KONTOER" value={String(totals.aktive)} sub={`av ${totals.total} konfigurerte`} icon="◈" />
        <KpiCard accent={accent} label="LIVE-MODUS" value={String(totals.live)} sub={totals.live === 0 ? "kun test" : "tar imot ekte betaling"} icon="$" deltaTone={totals.live > 0 ? "up" : "down"} />
        <KpiCard accent={accent} label={t("stripeBetalinger:fULLFoeRTEBetal")} value={String(totals.ok)} sub="siste 50 transaksjoner" icon="●" />
        <KpiCard accent={accent} label="OMSETNING (NOK)" value={formatNok(totals.totalNok)} sub="netto etter refusjon" icon="↗" />
      </div>

      {aiItems.length > 0 && <AiInsightRow items={aiItems} />}

      {showForm && (
        <Card title={form.id ? t("stripeBetalinger:redigerStripeKonto") : "Ny Stripe-konto"} className="col-span-12">
          <div className="grid grid-cols-2 gap-4">
            <Field label={t("stripeBetalinger:frontLaStaaTomFor")}>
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
                placeholder="f.eks. Royal Tan AS Hovedkonto"
                data-testid="input-account-label"
              />
            </Field>
            <Field label="Publishable key (pk_…)">
              <input
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.publishableKey}
                onChange={(e) => setForm({ ...form, publishableKey: e.target.value })}
                placeholder="pk_test_..."
                data-testid="input-publishable-key"
              />
            </Field>
            <Field label={`Secret key (sk_…) ${form.id ? t("stripeBetalinger:laStaaTomForAaBeholde") : ""}`}>
              <input
                type="password"
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.secretKey}
                onChange={(e) => setForm({ ...form, secretKey: e.target.value })}
                placeholder={form.id ? "•••• (uendret)" : "sk_test_..."}
                data-testid="input-secret-key"
              />
            </Field>
            <Field label={`Webhook signing secret (whsec_…) ${form.id ? t("stripeBetalinger:laStaaTomForAaBeholde") : ""}`}>
              <input
                type="password"
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.webhookSecret}
                onChange={(e) => setForm({ ...form, webhookSecret: e.target.value })}
                placeholder={form.id ? "•••• (uendret)" : "whsec_..."}
                data-testid="input-webhook-secret"
              />
            </Field>
            <Field label="Markeder (kommaseparert ISO-koder)">
              <input
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.markets}
                onChange={(e) => setForm({ ...form, markets: e.target.value })}
                placeholder="NO,SE,DK"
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
              Webhook-URL: <span className="text-slate-600">/api/webhooks/stripe/{form.frontId || "default"}</span>
            </div>
            {upsertM.isError && <span className="text-[11px] text-rose-600 font-mono">{String(upsertM.error)}</span>}
            <button
              type="button"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider"
              onClick={() => { setShowForm(false); setForm(EMPTY_FORM); }}
              data-testid="btn-cancel"
            >{t("stripeBetalinger:avbryt")}</button>
            <button
              type="button"
              className={`px-3 py-1.5 text-xs ${accent.bg} text-white rounded-md font-mono tracking-wider`}
              onClick={() => upsertM.mutate(form)}
              disabled={upsertM.isPending}
              data-testid="btn-save-provider"
            >{upsertM.isPending ? t("stripeBetalinger:lAGRER") : t("stripeBetalinger:lAGRE")}</button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Stripe-kontoer"
          subtitle={providers.length === 0 ? t("stripeBetalinger:ingenKontoerKonfigurertEnnaa") : t("stripeBetalinger:providersLengthKontoerFronterMedFallback", { count: providers.length })}
          className="col-span-12"
        >
          {providersQ.isLoading && <div className="py-6 text-center text-[12px] text-slate-500">Laster …</div>}
          {!providersQ.isLoading && providers.length === 0 && (
            <AdminEmptyState
              testIdPrefix="empty-providers"
              primaryAction={{
                label: t("stripeBetalinger:nyStripeKonto"),
                onClick: () => { setForm(EMPTY_FORM); setShowForm(true); },
                testId: "btn-empty-add-stripe-account",
              }}
            />
          )}
          {providers.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium">Etikett / front</th>
                    <th className="text-left py-2 font-medium">Modus</th>
                    <th className="text-left py-2 font-medium">Publishable</th>
                    <th className="text-left py-2 font-medium">Secret</th>
                    <th className="text-left py-2 font-medium">Webhook-secret</th>
                    <th className="text-left py-2 font-medium">Markeder</th>
                    <th className="text-left py-2 font-medium">Status</th>
                    <th className="text-right py-2 font-medium">Handling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {providers.map((p) => {
                    const front = fronts.find((f) => f.id === p.frontId);
                    return (
                      <tr key={p.id} data-testid={`row-provider-${p.id}`}>
                        <td className="py-2.5">
                          <div className="font-medium text-slate-800">{p.accountLabel ?? "(uten etikett)"}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{front?.name ?? "fallback (alle fronter)"}</div>
                        </td>
                        <td className="py-2.5">
                          <span className={`text-[10px] font-mono tracking-wider px-1.5 py-0.5 rounded ${p.mode === "live" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{p.mode.toUpperCase()}</span>
                        </td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{p.publishableKey ?? "—"}</td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{p.secretKeyLast4 ?? "—"}</td>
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
                                publishableKey: p.publishableKey ?? "",
                                secretKey: "",
                                webhookSecret: "",
                                markets: (p.markets ?? []).join(","),
                                isActive: p.isActive,
                              });
                              setShowForm(true);
                            }}
                            data-testid={`btn-edit-${p.id}`}
                          >{t("stripeBetalinger:rediger")}<//button>
                          <button
                            className="text-[11px] text-rose-600 font-medium hover:underline"
                            onClick={() => {
                              if (confirm(`Slette Stripe-konfigurasjon for ${p.accountLabel ?? "denne fronten"}?`)) {
                                deleteM.mutate(p.id);
                              }
                            }}
                            data-testid={`btn-delete-${p.id}`}
                          >{t("stripeBetalinger:slett")}<//button>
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
          subtitle={paymentsQ.isLoading ? "Laster …" : t("stripeBetalinger:paymentslengthBetalingPaymentslength1ErSortert", { paymentslength: payments.length, paymentslength1__er: payments.length === 1 ? "" : "er" })}
          className="col-span-12"
        >
          {paymentsQ.isLoading && <div className="py-6 text-center text-[12px] text-slate-500">Laster transaksjoner …</div>}
          {!paymentsQ.isLoading && payments.length === 0 && (
            <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-payments">
              <div className="text-[13px] font-semibold text-slate-700">{t("stripeBetalinger:ingenStripeTransaksjonerEnnaa")}</div>
              <div className="text-[12px] text-slate-500 mt-1">{t("stripeBetalinger:transaksjonerDukkerOppHerEtter")}</div>
            </div>
          )}
          {payments.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium">Dato</th>
                    <th className="text-left py-2 font-medium">Intent</th>
                    <th className="text-left py-2 font-medium">Ordre</th>
                    <th className="text-right py-2 font-medium">{t("stripeBetalinger:beloep")}</th>
                    <th className="text-right py-2 font-medium">Refundert</th>
                    <th className="text-left py-2 font-medium">Status</th>
                    <th className="text-left py-2 font-medium">Feil</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id} data-testid={`row-payment-${p.id}`}>
                      <td className="py-2.5 text-[11px] text-slate-500 whitespace-nowrap">{formatDateTime(p.createdAt)}</td>
                      <td className="py-2.5 font-mono text-[11px] text-slate-500" data-testid={`text-intent-${p.id}`}>{p.providerPaymentIntentId ?? "—"}</td>
                      <td className="py-2.5 font-mono text-[11px] text-slate-500">{p.orderId ? p.orderId.slice(0, 8) : (p.subscriptionId ? `sub:${p.subscriptionId.slice(0, 6)}` : "—")}</td>
                      <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-700">{formatNok(Number(p.amount), p.currency)}</td>
                      <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-500">{Number(p.refundedAmount ?? 0) > 0 ? formatNok(Number(p.refundedAmount), p.currency) : "—"}</td>
                      <td className="py-2.5"><StatusPill tone={statusTone(p.status)}>{statusLabel(p.status)}</StatusPill></td>
                      <td className="py-2.5 text-[11px] text-rose-700 font-mono">{p.failureCode ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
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

export default function StripeBetalinger() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Betalinger"]}
      pageTitle="Betalinger (Stripe)"
      pageSubtitle="Per-front PSP-konfigurasjon, transaksjonslogg og refusjon"
      nav={useKoblingerNav("betalinger")}
      accent={accent}
    >
      <StripeBetalingerPanel />
    </NerveShell>
  );
}
