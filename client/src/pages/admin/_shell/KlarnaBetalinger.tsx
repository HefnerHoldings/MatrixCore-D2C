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
    case "succeeded": return t("klarnaBetalinger:fullfoert");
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

const KLARNA_REGIONS = [
  { value: "eu", label: "Europa (api.klarna.com)" },
  { value: "na", label: "Nord-Amerika (api-na.klarna.com)" },
  { value: "oc", label: "Oseania (api-oc.klarna.com)" },
];

const KLARNA_PRODUCTS = [
  { id: "pay_now", label: "Pay now (kort/giro)" },
  { id: "pay_later", label: t("klarnaBetalinger:payLaterFaktura") },
  { id: "pay_over_time", label: "Pay over time (delbetaling)" },
];

interface ProviderForm {
  id: string | null;
  frontId: string;
  mode: "test" | "live";
  accountLabel: string;
  username: string;
  password: string;
  webhookSecret: string;
  region: "eu" | "na" | "oc";
  enabledProducts: string[];
  markets: string;
  isActive: boolean;
}

const EMPTY_FORM: ProviderForm = {
  id: null,
  frontId: "",
  mode: "test",
  accountLabel: "",
  username: "",
  password: "",
  webhookSecret: "",
  region: "eu",
  enabledProducts: ["pay_now", "pay_later", "pay_over_time"],
  markets: "NO,SE,DK,FI,DE",
  isActive: true,
};

export function KlarnaBetalingerPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const qc = useQueryClient();

  const providersQ = useQuery<{ ok: boolean; providers: PaymentProviderRow[] }>({
    queryKey: ["/api/admin/payment-providers", "klarna"],
    queryFn: () => fetchJson(`/api/admin/payment-providers?provider=klarna`),
  });
  const paymentsQ = useQuery<{ ok: boolean; payments: PaymentRow[] }>({
    queryKey: ["/api/admin/payments", "klarna"],
    queryFn: () => fetchJson(`/api/admin/payments?provider=klarna&limit=50`),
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

  const upsertM = useMutation({
    mutationFn: (data: ProviderForm) => postJson(`/api/admin/payment-providers`, {
      id: data.id ?? undefined,
      provider: "klarna",
      frontId: data.frontId || null,
      mode: data.mode,
      accountLabel: data.accountLabel || undefined,
      // Klarna bruker username + password (Basic Auth). publishableKey = username,
      // secretKey = password — slik at maskering fungerer som vanlig.
      publishableKey: data.username || undefined,
      secretKey: data.password || undefined,
      webhookSecret: data.webhookSecret || undefined,
      config: {
        region: data.region,
        enabledProducts: data.enabledProducts,
      },
      markets: data.markets.split(",").map((s) => s.trim()).filter(Boolean),
      isActive: data.isActive,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/payment-providers", "klarna"] });
      setForm(EMPTY_FORM);
      setShowForm(false);
    },
  });

  const deleteM = useMutation({
    mutationFn: (id: string) => postJson(`/api/admin/payment-providers/${id}`, {}, "DELETE"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/payment-providers", "klarna"] }),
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
    aiItems.push({ tone: "kritisk", label: "DATAFEIL", text: "Klarte ikke hente Klarna-konfigurasjoner.", sub: String(providersQ.error) });
  } else if (providers.length === 0) {
    aiItems.push({ tone: "advarsel", label: t("klarnaBetalinger:iNGENKonfig"), text: t("klarnaBetalinger:ingenKlarnaKontoErKonfigurert"), sub: "Opprett MID i Klarna Merchant Portal og legg inn API-credentials her." });
  } else if (totals.live === 0) {
    aiItems.push({ tone: "advarsel", label: "KUN TEST", text: t("klarnaBetalinger:alleKlarnaKontoerErI"), sub: t("klarnaBetalinger:byttTilLiveRegionFoer") });
  } else {
    aiItems.push({ tone: "mulighet", label: "AKTIV", text: t("klarnaBetalinger:totalsLiveLiveKontoerTarImotKlarna", { count: totals.live }), sub: t("klarnaBetalinger:huskKlarnaHarIkkeRecurring") });
  }
  if (payments.some((p) => p.status === "failed" || p.status === "psp_failed")) {
    const n = payments.filter((p) => p.status === "failed" || p.status === "psp_failed").length;
    aiItems.push({ tone: "kritisk", label: "AVSLAG", text: t("klarnaBetalinger:nAvslaatteKlarnaBestillingN1er", { n1er: n === 1 ? "" : "er" }), sub: t("klarnaBetalinger:sjekkFraudStatusMestVanlig") });
  }

  return (
    <>
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[22px] font-semibold text-slate-900">Betalinger (Klarna)</div>
          <div className="text-sm text-slate-500 mt-0.5" data-testid="text-klarna-subtitle">Per-front Klarna Checkout + Order Management. Pay now / later / over time.</div>
        </div>
        <button
          className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
          data-testid="btn-add-klarna-account"
          onClick={() => { setForm(EMPTY_FORM); setShowForm(true); }}
        >+ Ny Klarna-konto</button>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE KONTOER" value={String(totals.aktive)} sub={`av ${totals.total} konfigurerte`} icon="◈" />
        <KpiCard accent={accent} label="LIVE-MODUS" value={String(totals.live)} sub={totals.live === 0 ? "kun playground" : "tar imot ekte ordre"} icon="$" deltaTone={totals.live > 0 ? "up" : "down"} />
        <KpiCard accent={accent} label={t("klarnaBetalinger:fULLFoeRTE")} value={String(totals.ok)} sub="siste 50 ordre" icon="●" />
        <KpiCard accent={accent} label="OMSETNING (NOK)" value={formatNok(totals.totalNok)} sub="netto etter refusjon" icon="↗" />
      </div>

      {aiItems.length > 0 && <AiInsightRow items={aiItems} />}

      {showForm && (
        <Card title={form.id ? t("klarnaBetalinger:redigerKlarnaKonto") : "Ny Klarna-konto"} className="col-span-12">
          <div className="grid grid-cols-2 gap-4">
            <Field label={t("klarnaBetalinger:frontLaStaaTomFor")}>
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
                placeholder="f.eks. Royal Tan AS Klarna NO"
                data-testid="input-account-label"
              />
            </Field>
            <Field label="API-region">
              <select
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm"
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value as ProviderForm["region"] })}
                data-testid="select-region"
              >
                {KLARNA_REGIONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Username (PK_…)">
              <input
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="PK00000000_..."
                data-testid="input-username"
              />
            </Field>
            <Field label={`Password ${form.id ? t("klarnaBetalinger:laStaaTomForAaBeholde") : ""}`}>
              <input
                type="password"
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder={form.id ? "•••• (uendret)" : "klarna API password"}
                data-testid="input-password"
              />
            </Field>
            <Field label={`Webhook-token (Bearer) ${form.id ? t("klarnaBetalinger:laStaaTomForAaBeholde") : ""}`}>
              <input
                type="password"
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.webhookSecret}
                onChange={(e) => setForm({ ...form, webhookSecret: e.target.value })}
                placeholder={form.id ? "•••• (uendret)" : "shared bearer token"}
                data-testid="input-webhook-secret"
              />
            </Field>
            <Field label="Markeder (kommaseparert ISO-koder)">
              <input
                className="w-full border border-slate-300 rounded-md px-2 py-1.5 text-sm font-mono"
                value={form.markets}
                onChange={(e) => setForm({ ...form, markets: e.target.value })}
                placeholder="NO,SE,DK,FI,DE"
                data-testid="input-markets"
              />
            </Field>
            <Field label={t("klarnaBetalinger:aktiverteProdukter")}>
              <div className="flex flex-wrap gap-2">
                {KLARNA_PRODUCTS.map((p) => {
                  const enabled = form.enabledProducts.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`px-2 py-1 text-[11px] font-mono tracking-wider rounded-md border ${enabled ? `${accent.bg} text-white border-transparent` : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
                      onClick={() => {
                        const next = enabled
                          ? form.enabledProducts.filter((x) => x !== p.id)
                          : [...form.enabledProducts, p.id];
                        setForm({ ...form, enabledProducts: next });
                      }}
                      data-testid={`btn-product-${p.id}`}
                    >{p.label}</button>
                  );
                })}
              </div>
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
              Webhook-URL: <span className="text-slate-600">/api/webhooks/klarna/{form.frontId || "default"}</span>
            </div>
            {upsertM.isError && <span className="text-[11px] text-rose-600 font-mono">{String(upsertM.error)}</span>}
            <button
              type="button"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider"
              onClick={() => { setShowForm(false); setForm(EMPTY_FORM); }}
              data-testid="btn-cancel"
            >{t("klarnaBetalinger:avbryt")}</button>
            <button
              type="button"
              className={`px-3 py-1.5 text-xs ${accent.bg} text-white rounded-md font-mono tracking-wider`}
              onClick={() => upsertM.mutate(form)}
              disabled={upsertM.isPending}
              data-testid="btn-save-provider"
            >{upsertM.isPending ? t("klarnaBetalinger:lAGRER") : t("klarnaBetalinger:lAGRE")}</button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Klarna-kontoer"
          subtitle={providers.length === 0 ? t("klarnaBetalinger:ingenKontoerKonfigurertEnnaa") : t("klarnaBetalinger:providersLengthKontoer", { count: providers.length })}
          className="col-span-12"
        >
          {providersQ.isLoading && <div className="py-6 text-center text-[12px] text-slate-500">Laster …</div>}
          {!providersQ.isLoading && providers.length === 0 && (
            <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-providers">
              <div className="text-[13px] font-semibold text-slate-700">Ingen Klarna-kontoer</div>
              <div className="text-[12px] text-slate-500 mt-1">{t("klarnaBetalinger:leggTilEnKontoFor")}</div>
            </div>
          )}
          {providers.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium">Etikett / front</th>
                    <th className="text-left py-2 font-medium">Modus</th>
                    <th className="text-left py-2 font-medium">Region</th>
                    <th className="text-left py-2 font-medium">Username</th>
                    <th className="text-left py-2 font-medium">Password</th>
                    <th className="text-left py-2 font-medium">{t("klarnaBetalinger:produkter")}</th>
                    <th className="text-left py-2 font-medium">Markeder</th>
                    <th className="text-left py-2 font-medium">Status</th>
                    <th className="text-right py-2 font-medium">Handling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {providers.map((p) => {
                    const front = fronts.find((f) => f.id === p.frontId);
                    const cfg = (p.config ?? {}) as Record<string, unknown>;
                    const products = Array.isArray(cfg.enabledProducts) ? (cfg.enabledProducts as string[]) : [];
                    return (
                      <tr key={p.id} data-testid={`row-provider-${p.id}`}>
                        <td className="py-2.5">
                          <div className="font-medium text-slate-800">{p.accountLabel ?? "(uten etikett)"}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{front?.name ?? "fallback (alle fronter)"}</div>
                        </td>
                        <td className="py-2.5">
                          <span className={`text-[10px] font-mono tracking-wider px-1.5 py-0.5 rounded ${p.mode === "live" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{p.mode.toUpperCase()}</span>
                        </td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{String(cfg.region ?? "eu")}</td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{p.publishableKey ?? "—"}</td>
                        <td className="py-2.5 font-mono text-[11px] text-slate-500">{p.secretKeyLast4 ?? "—"}</td>
                        <td className="py-2.5 text-[11px] text-slate-500 font-mono">{products.join(", ") || "—"}</td>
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
                                username: p.publishableKey ?? "",
                                password: "",
                                webhookSecret: "",
                                region: ((cfg.region as ProviderForm["region"]) ?? "eu"),
                                enabledProducts: products.length > 0 ? products : ["pay_now", "pay_later", "pay_over_time"],
                                markets: (p.markets ?? []).join(","),
                                isActive: p.isActive,
                              });
                              setShowForm(true);
                            }}
                            data-testid={`btn-edit-${p.id}`}
                          >{t("klarnaBetalinger:rediger")}<//button>
                          <button
                            className="text-[11px] text-rose-600 font-medium hover:underline"
                            onClick={() => {
                              if (confirm(`Slette Klarna-konfigurasjon for ${p.accountLabel ?? "denne fronten"}?`)) {
                                deleteM.mutate(p.id);
                              }
                            }}
                            data-testid={`btn-delete-${p.id}`}
                          >{t("klarnaBetalinger:slett")}<//button>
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
          subtitle={paymentsQ.isLoading ? "Laster …" : t("klarnaBetalinger:paymentslengthOrdrePaymentslength1SortertNyest", { paymentslength: payments.length, paymentslength1__: payments.length === 1 ? "" : "" })}
          className="col-span-12"
        >
          {paymentsQ.isLoading && <div className="py-6 text-center text-[12px] text-slate-500">Laster transaksjoner …</div>}
          {!paymentsQ.isLoading && payments.length === 0 && (
            <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-payments">
              <div className="text-[13px] font-semibold text-slate-700">{t("klarnaBetalinger:ingenKlarnaTransaksjonerEnnaa")}</div>
              <div className="text-[12px] text-slate-500 mt-1">{t("klarnaBetalinger:ordreDukkerOppHerEtter")}</div>
            </div>
          )}
          {payments.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium">Dato</th>
                    <th className="text-left py-2 font-medium">Klarna order_id</th>
                    <th className="text-left py-2 font-medium">Ordre</th>
                    <th className="text-right py-2 font-medium">{t("klarnaBetalinger:beloep")}</th>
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
                      <td className="py-2.5 font-mono text-[11px] text-slate-500">{p.orderId ? p.orderId.slice(0, 8) : "—"}</td>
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

export default function KlarnaBetalinger() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Betalinger", "Klarna"]}
      pageTitle="Betalinger (Klarna)"
      pageSubtitle="Per-front Klarna Checkout + Order Management. Pay now / later / over time."
      nav={useKoblingerNav("klarna")}
      accent={accent}
    >
      <KlarnaBetalingerPanel />
    </NerveShell>
  );
}
