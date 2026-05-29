// Task #3015 — Lønnsomhets-konsoll.
//
// Fire faner: Blended (MER/nCAC/ROAS pr kanal/kampanje), SKU-profitt,
// Cohort-LTV, og Alarmer (regler + AI-insights). Eksport CSV/PDF øverst.
// Task #3042 — HoldbackKpiKort med trend-graf og lenke til hold-back-siden.
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { apiRequest } from "@/lib/queryClient";
import { formatCurrency } from "@/hooks/useAdminApi";

type Tab = "blended" | "sku" | "cohort" | "alarmer";
const NOK = (ore: number | null | undefined) => formatCurrency(ore ?? 0, "NOK");

interface HoldbackDayPoint { date: string; heldBack: number; released: number; excluded: number; }
interface HoldbackSummary {
  windowMinutes: number; heldBack: number; released: number; excluded: number;
  rejected: number; pendingNow: number; invoicePendingNow: number;
  trend: HoldbackDayPoint[];
}

interface BlendedItem {
  bucket: string; channel: string; campaignName: string | null;
  revenueOre: number; variableCostOre: number; refundsOre: number;
  adSpendOre: number; contributionMarginOre: number; netProfitOre: number;
  orders: number; units: number; roas: number | null; mer: number | null; ncacOre: number | null;
}
interface SkuItem {
  productId: string; sku: string | null; productName: string | null;
  units: number; orders: number;
  revenueOre: number; cogsOre: number; shippingOre: number; pspFeeOre: number;
  refundsOre: number; returnsCostOre: number; adSpendOre: number;
  netProfitOre: number; marginPct: number;
}
interface CohortItem {
  cohort: string; customers: number;
  cumulativeRevenuePerCustomerOre: Record<number, number>;
}
interface Rule {
  id: string; name: string; metric: string; operator: string;
  threshold: string; window_days: number; scope: string; active: boolean;
  last_evaluated_at: string | null; last_triggered_at: string | null;
}
interface Insight { id: string; period_start: string; period_end: string; version: number; model: string | null; body_md: string; created_at: string; }

export default function LonnsomhetsKonsoll() {
  const [tab, setTab] = useState<Tab>("blended");
  const [days, setDays] = useState(30);
  const [channel, setChannel] = useState<string>("");

  return (
    <div className="space-y-4 p-4" data-testid="page-lonnsomhets-konsoll">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Lønnsomhets-konsoll</h1>
          <p className="text-sm text-gray-500">Blended attribution, SKU-profitt, cohort-LTV og alarmer på tvers av kanaler.</p>
        </div>
        <div className="flex gap-2">
          <select
            data-testid="select-days"
            value={days} onChange={(e) => setDays(Number(e.target.value))}
            className="rounded border px-2 py-1 text-sm"
          >
            <option value={7}>Siste 7 dager</option>
            <option value={14}>Siste 14 dager</option>
            <option value={28}>Siste 28 dager</option>
            <option value={30}>Siste 30 dager</option>
            <option value={90}>Siste 90 dager</option>
          </select>
          <select
            data-testid="select-channel"
            value={channel} onChange={(e) => setChannel(e.target.value)}
            className="rounded border px-2 py-1 text-sm"
          >
            <option value="">Alle kanaler</option>
            <option value="meta">Meta</option>
            <option value="google">Google</option>
            <option value="tiktok">TikTok</option>
            <option value="email">E-post</option>
            <option value="organic">Organisk</option>
            <option value="direct">Direkte</option>
            <option value="referral">Referral</option>
            <option value="other">Annet</option>
          </select>
          <a
            data-testid="link-export-csv"
            href={`/api/admin/profit-dashboard/export.csv?days=${days}`}
            className="rounded border px-3 py-1 text-sm hover:bg-gray-50"
          >Eksporter CSV</a>
          <a
            data-testid="link-export-pdf"
            href={`/api/admin/profit-dashboard/export.pdf?days=${days}`}
            className="rounded border px-3 py-1 text-sm hover:bg-gray-50"
          >Eksporter PDF</a>
        </div>
      </header>

      <nav className="flex gap-1 border-b">
        {[
          { k: "blended", label: "Blended attribution" },
          { k: "sku", label: "SKU-profitt" },
          { k: "cohort", label: "Cohort-LTV" },
          { k: "alarmer", label: "Alarmer & AI-insights" },
        ].map((t) => (
          <button
            key={t.k}
            data-testid={`tab-${t.k}`}
            onClick={() => setTab(t.k as Tab)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${
              tab === t.k ? "border-blue-600 font-semibold text-blue-700" : "border-transparent text-gray-600"
            }`}
          >{t.label}</button>
        ))}
      </nav>

      <HoldbackKpiKort days={days} />

      {tab === "blended" && <BlendedTab days={days} channel={channel} />}
      {tab === "sku" && <SkuTab days={days} />}
      {tab === "cohort" && <CohortTab channel={channel} />}
      {tab === "alarmer" && <AlarmerTab />}
    </div>
  );
}

function BlendedTab({ days, channel }: { days: number; channel: string }) {
  const [groupBy, setGroupBy] = useState<"channel" | "campaign" | "day">("channel");
  const { data, isLoading } = useQuery<{ items: BlendedItem[] }>({
    queryKey: ["profit-dashboard", "blended", days, channel, groupBy],
    queryFn: async () => {
      const url = `/api/admin/profit-dashboard/blended?days=${days}&groupBy=${groupBy}${channel ? `&channel=${channel}` : ""}`;
      const res = await apiRequest("GET", url);
      return res.json();
    },
  });
  const items = data?.items ?? [];
  const totals = useMemo(() => {
    const acc = { revenue: 0, ad: 0, orders: 0, net: 0, refunds: 0 };
    for (const it of items) {
      acc.revenue += it.revenueOre; acc.ad += it.adSpendOre; acc.orders += it.orders;
      acc.net += it.netProfitOre; acc.refunds += it.refundsOre;
    }
    return acc;
  }, [items]);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Revenue" value={NOK(totals.revenue)} testId="kpi-revenue" />
        <Kpi label="Ad-spend (tilskrevet)" value={NOK(totals.ad)} testId="kpi-ad-spend" />
        <Kpi label="Blended ROAS" value={totals.ad > 0 ? (totals.revenue / totals.ad).toFixed(2) + "x" : "—"} testId="kpi-roas" />
        <Kpi label="nCAC" value={totals.orders > 0 ? NOK(Math.round(totals.ad / totals.orders)) : "—"} testId="kpi-ncac" />
        <Kpi label="Netto-profitt" value={NOK(totals.net)} testId="kpi-net" />
      </div>
      <div className="flex items-center gap-2 text-sm">
        <span>Grupper på:</span>
        {(["channel", "campaign", "day"] as const).map((g) => (
          <button
            key={g}
            data-testid={`groupby-${g}`}
            onClick={() => setGroupBy(g)}
            className={`rounded border px-2 py-1 ${groupBy === g ? "bg-blue-600 text-white" : "bg-white"}`}
          >{g === "channel" ? "Kanal" : g === "campaign" ? "Kampanje" : "Dag"}</button>
        ))}
      </div>
      {isLoading ? <p>Laster…</p> : (
        <div className="overflow-x-auto rounded border">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                <th className="px-3 py-2">{groupBy === "campaign" ? "Kampanje" : groupBy === "day" ? "Dag" : "Kanal"}</th>
                <th className="px-3 py-2 text-right">Revenue</th>
                <th className="px-3 py-2 text-right">Ad-spend</th>
                <th className="px-3 py-2 text-right">ROAS</th>
                <th className="px-3 py-2 text-right">nCAC</th>
                <th className="px-3 py-2 text-right">Kontrib. margin</th>
                <th className="px-3 py-2 text-right">Netto profitt</th>
                <th className="px-3 py-2 text-right">Ordrer</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => (
                <tr key={`${it.bucket}-${idx}`} data-testid={`row-blended-${it.bucket}`} className="border-t">
                  <td className="px-3 py-2">{it.bucket} {it.campaignName ? <span className="text-gray-500">({it.campaignName})</span> : null}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.revenueOre)}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.adSpendOre)}</td>
                  <td className="px-3 py-2 text-right">{it.roas !== null ? it.roas.toFixed(2) + "x" : "—"}</td>
                  <td className="px-3 py-2 text-right">{it.ncacOre !== null ? NOK(it.ncacOre) : "—"}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.contributionMarginOre)}</td>
                  <td className={`px-3 py-2 text-right ${it.netProfitOre < 0 ? "text-red-700" : ""}`}>{NOK(it.netProfitOre)}</td>
                  <td className="px-3 py-2 text-right">{it.orders}</td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr><td colSpan={8} className="px-3 py-6 text-center text-gray-500">Ingen data ennå. Kjør snapshot eller vent på nattlig job.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SkuTab({ days }: { days: number }) {
  const { data, isLoading } = useQuery<{ items: SkuItem[] }>({
    queryKey: ["profit-dashboard", "sku", days],
    queryFn: async () => (await apiRequest("GET", `/api/admin/profit-dashboard/sku?days=${days}`)).json(),
  });
  const items = data?.items ?? [];
  return (
    <div className="space-y-2">
      {isLoading ? <p>Laster…</p> : (
        <div className="overflow-x-auto rounded border">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">Produkt</th>
                <th className="px-3 py-2 text-right">Units</th>
                <th className="px-3 py-2 text-right">Revenue</th>
                <th className="px-3 py-2 text-right">COGS</th>
                <th className="px-3 py-2 text-right">Frakt</th>
                <th className="px-3 py-2 text-right">PSP-fee</th>
                <th className="px-3 py-2 text-right">Refusjoner</th>
                <th className="px-3 py-2 text-right">Retur-cost</th>
                <th className="px-3 py-2 text-right">Ad-spend</th>
                <th className="px-3 py-2 text-right">Netto</th>
                <th className="px-3 py-2 text-right">Margin %</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.productId} data-testid={`row-sku-${it.productId}`} className="border-t">
                  <td className="px-3 py-2 font-mono text-xs">{it.sku ?? "—"}</td>
                  <td className="px-3 py-2">{it.productName ?? "—"}</td>
                  <td className="px-3 py-2 text-right">{it.units}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.revenueOre)}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.cogsOre)}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.shippingOre)}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.pspFeeOre)}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.refundsOre)}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.returnsCostOre)}</td>
                  <td className="px-3 py-2 text-right">{NOK(it.adSpendOre)}</td>
                  <td className={`px-3 py-2 text-right font-semibold ${it.netProfitOre < 0 ? "text-red-700" : "text-emerald-700"}`}>{NOK(it.netProfitOre)}</td>
                  <td className="px-3 py-2 text-right">{it.marginPct.toFixed(1)} %</td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr><td colSpan={12} className="px-3 py-6 text-center text-gray-500">Ingen SKU-data tilgjengelig.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CohortTab({ channel }: { channel: string }) {
  const [months, setMonths] = useState(12);
  const [firstProduct, setFirstProduct] = useState("");
  const { data: productsData } = useQuery<{ items: Array<{ id: string; name: string }> }>({
    queryKey: ["profit-dashboard", "products-lookup"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/products?limit=200")).json().catch(() => ({ items: [] })),
  });
  const products = productsData?.items ?? [];
  const { data, isLoading } = useQuery<{ cohorts: CohortItem[] }>({
    queryKey: ["profit-dashboard", "cohort", months, channel, firstProduct],
    queryFn: async () => {
      const params = new URLSearchParams({ months: String(months) });
      if (channel) params.set("channel", channel);
      if (firstProduct) params.set("firstProduct", firstProduct);
      const url = `/api/admin/profit-dashboard/cohort-ltv?${params.toString()}`;
      return (await apiRequest("GET", url)).json();
    },
  });
  const cohorts = data?.cohorts ?? [];
  const maxMonth = useMemo(() => {
    let m = 0;
    for (const c of cohorts) for (const k of Object.keys(c.cumulativeRevenuePerCustomerOre)) m = Math.max(m, Number(k));
    return m;
  }, [cohorts]);
  const maxValue = useMemo(() => {
    let m = 0;
    for (const c of cohorts) for (const v of Object.values(c.cumulativeRevenuePerCustomerOre)) m = Math.max(m, v);
    return m || 1;
  }, [cohorts]);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm">
        <span>Måneder:</span>
        <select value={months} onChange={(e) => setMonths(Number(e.target.value))} data-testid="select-cohort-months" className="rounded border px-2 py-1">
          <option value={6}>6</option><option value={12}>12</option><option value={18}>18</option><option value={24}>24</option>
        </select>
        <span className="ml-3">Første produkt:</span>
        <select
          value={firstProduct}
          onChange={(e) => setFirstProduct(e.target.value)}
          data-testid="select-cohort-first-product"
          className="rounded border px-2 py-1"
        >
          <option value="">Alle</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>
      {isLoading ? <p>Laster…</p> : (
        <div className="overflow-x-auto rounded border">
          <table className="text-xs">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-2 py-1 text-left">Kohort</th>
                <th className="px-2 py-1 text-right">Kunder</th>
                {Array.from({ length: maxMonth + 1 }).map((_, i) => (
                  <th key={i} className="px-2 py-1 text-right">M{i}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cohorts.map((c) => (
                <tr key={c.cohort} data-testid={`row-cohort-${c.cohort}`} className="border-t">
                  <td className="whitespace-nowrap px-2 py-1">{c.cohort.slice(0, 7)}</td>
                  <td className="px-2 py-1 text-right">{c.customers}</td>
                  {Array.from({ length: maxMonth + 1 }).map((_, i) => {
                    const v = c.cumulativeRevenuePerCustomerOre[i];
                    const intensity = v ? Math.min(1, v / maxValue) : 0;
                    return (
                      <td key={i} className="px-2 py-1 text-right" style={{ background: `rgba(37, 99, 235, ${intensity * 0.5})` }}>
                        {v !== undefined ? NOK(v) : ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {cohorts.length === 0 && (
                <tr><td colSpan={maxMonth + 3} className="px-2 py-4 text-center text-gray-500">Ingen kohort-data.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AlarmerTab() {
  const qc = useQueryClient();
  const { data: rulesData } = useQuery<{ rules: Rule[] }>({
    queryKey: ["profit-dashboard", "rules"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/profit-dashboard/rules")).json(),
  });
  const { data: insightsData } = useQuery<{ items: Insight[] }>({
    queryKey: ["profit-dashboard", "insights"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/profit-dashboard/insights")).json(),
  });
  const regen = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/admin/profit-dashboard/insights/regenerate")).json(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profit-dashboard", "insights"] }),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/profit-dashboard/rules/${id}`)).json(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profit-dashboard", "rules"] }),
  });
  const create = useMutation({
    mutationFn: async (body: Record<string, unknown>) => (await apiRequest("POST", "/api/admin/profit-dashboard/rules", body)).json(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profit-dashboard", "rules"] }),
  });

  const [form, setForm] = useState({
    name: "", metric: "sku_margin_ore", operator: "lt", threshold: "0",
    windowDays: "21", scope: "product",
  });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">AI-insights</h2>
          <button
            data-testid="button-regen-insights"
            onClick={() => regen.mutate()}
            disabled={regen.isPending}
            className="rounded border px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-50"
          >{regen.isPending ? "Genererer…" : "Generer ny"}</button>
        </div>
        <div className="space-y-2">
          {(insightsData?.items ?? []).map((it) => (
            <article key={it.id} data-testid={`insight-${it.id}`} className="rounded border bg-white p-3">
              <header className="mb-1 flex justify-between text-xs text-gray-500">
                <span>{it.period_start} → {it.period_end} (v{it.version})</span>
                <span>{it.model ?? ""}</span>
              </header>
              <p className="whitespace-pre-wrap text-sm">{it.body_md}</p>
            </article>
          ))}
          {(!insightsData?.items || insightsData.items.length === 0) && (
            <p className="text-sm text-gray-500">Ingen insights generert ennå. Trykk "Generer ny" eller vent på nattlig job.</p>
          )}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Alarm-regler</h2>
        <form
          data-testid="form-create-rule"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name.trim()) return;
            create.mutate({
              name: form.name, metric: form.metric, operator: form.operator,
              threshold: Number(form.threshold), windowDays: Number(form.windowDays),
              scope: form.scope, active: true,
            });
            setForm({ ...form, name: "" });
          }}
          className="grid grid-cols-2 gap-2 rounded border bg-white p-3 text-sm"
        >
          <input data-testid="input-rule-name" className="col-span-2 rounded border px-2 py-1" placeholder="Navn (f.eks. Driftsko: SKU under null)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <select data-testid="select-rule-metric" className="rounded border px-2 py-1" value={form.metric} onChange={(e) => setForm({ ...form, metric: e.target.value })}>
            <option value="sku_margin_ore">SKU netto-margin (ØRE)</option>
            <option value="sku_margin_pct">SKU netto-margin (%)</option>
            <option value="roas">ROAS</option>
            <option value="ncac_ore">nCAC (ØRE)</option>
            <option value="mer">MER</option>
            <option value="ad_spend_ore">Ad-spend (ØRE)</option>
            <option value="channel_revenue_ore">Kanal-revenue (ØRE)</option>
          </select>
          <select data-testid="select-rule-operator" className="rounded border px-2 py-1" value={form.operator} onChange={(e) => setForm({ ...form, operator: e.target.value })}>
            <option value="lt">mindre enn</option>
            <option value="lte">mindre eller lik</option>
            <option value="gt">større enn</option>
            <option value="gte">større eller lik</option>
            <option value="pct_change">%-endring uke-over-uke</option>
          </select>
          <input data-testid="input-rule-threshold" className="rounded border px-2 py-1" placeholder="Terskel" value={form.threshold} onChange={(e) => setForm({ ...form, threshold: e.target.value })} />
          <input data-testid="input-rule-window" className="rounded border px-2 py-1" placeholder="Vindu (dager)" value={form.windowDays} onChange={(e) => setForm({ ...form, windowDays: e.target.value })} />
          <select data-testid="select-rule-scope" className="rounded border px-2 py-1" value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })}>
            <option value="tenant">Hele tenant</option>
            <option value="channel">Per kanal</option>
            <option value="campaign">Per kampanje</option>
            <option value="product">Per produkt</option>
          </select>
          <button data-testid="button-create-rule" type="submit" className="col-span-2 rounded bg-blue-600 px-3 py-1 text-white">Lagre regel</button>
        </form>

        <div className="rounded border bg-white">
          {(rulesData?.rules ?? []).map((r) => (
            <div key={r.id} data-testid={`rule-${r.id}`} className="flex items-center justify-between border-b px-3 py-2 text-sm last:border-b-0">
              <div>
                <div className="font-medium">{r.name} {r.active ? <span className="ml-2 rounded bg-emerald-100 px-1 text-xs text-emerald-700">aktiv</span> : <span className="ml-2 rounded bg-gray-100 px-1 text-xs">pause</span>}</div>
                <div className="text-xs text-gray-500">{r.metric} {r.operator} {r.threshold} · vindu {r.window_days}d · scope {r.scope}{r.last_triggered_at ? ` · sist trigget ${new Date(r.last_triggered_at).toLocaleString("nb-NO")}` : ""}</div>
              </div>
              <button
                data-testid={`button-delete-rule-${r.id}`}
                onClick={() => remove.mutate(r.id)}
                className="rounded border px-2 py-1 text-xs hover:bg-red-50"
              >Slett</button>
            </div>
          ))}
          {(!rulesData?.rules || rulesData.rules.length === 0) && (
            <p className="px-3 py-4 text-sm text-gray-500">Ingen regler ennå.</p>
          )}
        </div>
      </section>
    </div>
  );
}

function HoldbackKpiKort({ days }: { days: number }) {
  const windowMinutes = days * 24 * 60;
  const { data, isLoading } = useQuery<HoldbackSummary>({
    queryKey: ["holdback-telemetry-summary", days],
    queryFn: async () =>
      (await apiRequest("GET", `/api/admin/cdp/holdback/telemetry/summary?days=14&windowMinutes=${windowMinutes}`)).json(),
    staleTime: 60_000,
  });

  const trend = data?.trend ?? [];
  const maxVal = useMemo(() => Math.max(...trend.flatMap((d) => [d.heldBack, d.released, d.excluded]), 1), [trend]);
  const total = data ? data.heldBack : 0;
  const releasedPct = total > 0 ? Math.round((data!.released / total) * 100) : 0;
  const excludedPct = total > 0 ? Math.round((data!.excluded / total) * 100) : 0;

  const BAR_H = 40;
  const BAR_W = 12;

  return (
    <div className="rounded border bg-white p-4" data-testid="holdback-kpi-kort">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Konverterings-hold-back</h2>
          <p className="text-xs text-gray-400">Siste {days} dager — anti-svindel-relé</p>
        </div>
        <Link
          href="/admin/nettbutikk/holdback?status=held_back"
          data-testid="link-holdback-konsoll"
          className="rounded border px-2 py-1 text-xs hover:bg-gray-50"
        >
          Se hold-back-kø →
        </Link>
      </div>

      {isLoading ? (
        <p className="text-sm text-gray-400">Laster…</p>
      ) : (
        <div className="flex flex-wrap items-start gap-6">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div data-testid="holdback-kpi-held-back">
              <div className="text-2xl font-bold text-amber-600">{data?.heldBack ?? 0}</div>
              <div className="text-xs text-gray-500">Holdt tilbake</div>
            </div>
            <div data-testid="holdback-kpi-released">
              <div className="text-2xl font-bold text-emerald-600">{data?.released ?? 0}</div>
              <div className="text-xs text-gray-500">Sluppet ({releasedPct} %)</div>
            </div>
            <div data-testid="holdback-kpi-excluded">
              <div className="text-2xl font-bold text-red-600">{data?.excluded ?? 0}</div>
              <div className="text-xs text-gray-500">Ekskludert ({excludedPct} %)</div>
            </div>
          </div>

          <div className="flex items-center gap-1 text-xs text-gray-400">
            <span className="mr-1 font-medium text-gray-600">Venter nå:</span>
            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-700" data-testid="holdback-kpi-pending-now">
              {data?.pendingNow ?? 0} fraud
            </span>
            <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700" data-testid="holdback-kpi-invoice-now">
              {data?.invoicePendingNow ?? 0} faktura
            </span>
          </div>

          {trend.length > 0 && (
            <div className="flex flex-col gap-1">
              <div className="flex items-end gap-[2px]" data-testid="holdback-trend-chart" title="Hold-back-trend siste 14 dager">
                {trend.map((pt) => {
                  const hH = Math.round((pt.heldBack / maxVal) * BAR_H);
                  const rH = Math.round((pt.released / maxVal) * BAR_H);
                  const eH = Math.round((pt.excluded / maxVal) * BAR_H);
                  const total = hH + rH + eH;
                  return (
                    <svg
                      key={pt.date}
                      width={BAR_W}
                      height={BAR_H}
                      className="shrink-0"
                      title={`${pt.date}: holdt ${pt.heldBack}, sluppet ${pt.released}, ekskl. ${pt.excluded}`}
                    >
                      {total === 0 ? (
                        <rect x="2" y={BAR_H - 2} width={BAR_W - 4} height={2} fill="#e5e7eb" rx="1" />
                      ) : (
                        <>
                          <rect x="2" y={BAR_H - eH} width={BAR_W - 4} height={eH} fill="#ef4444" rx="1" />
                          <rect x="2" y={BAR_H - eH - rH} width={BAR_W - 4} height={rH} fill="#10b981" />
                          <rect x="2" y={BAR_H - eH - rH - hH} width={BAR_W - 4} height={hH} fill="#f59e0b" />
                        </>
                      )}
                    </svg>
                  );
                })}
              </div>
              <div className="flex gap-3 text-xs text-gray-500">
                <span><span className="inline-block h-2 w-2 rounded-sm bg-amber-400 mr-1" />Holdt</span>
                <span><span className="inline-block h-2 w-2 rounded-sm bg-emerald-500 mr-1" />Sluppet</span>
                <span><span className="inline-block h-2 w-2 rounded-sm bg-red-500 mr-1" />Ekskl.</span>
                <span className="ml-auto text-gray-400">14 dager</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded border bg-white p-3" data-testid={testId}>
      <div className="text-xs uppercase text-gray-500">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
    </div>
  );
}
