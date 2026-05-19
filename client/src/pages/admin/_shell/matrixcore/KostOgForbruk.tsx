// Task #2866 — Cost-attribution-dashboard.
//
// Tidligere AI-fokusert (Task #2489) — nå unifisert. Viser kost pr.
// tenant pr. kategori (AI, e-post, SMS, lagring, API, bandwidth) med
// månedlig trendlinje, modul-breakdown, drill-down til enkelt-events,
// budsjett-konfig med 80/100 %-varsler og CSV-faktura-eksport.
// Plattform-superadmin ser top-10 dyreste tenants som egen widget.
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, matrixcoreNav } from "../shared/_shell";

const accent = ACCENTS.amber;

const CATEGORIES = ["ai", "email", "sms", "storage", "api", "bandwidth"] as const;
type Category = (typeof CATEGORIES)[number];

interface Breakdown {
  category: string;
  amountOre: number;
  events: number;
  quantity: number;
}
interface TrendPoint { period: string; amountOre: number; events: number }
interface BudgetStatus {
  budget: {
    id: string;
    tenantId: string;
    category: string | null;
    monthlyBudgetOre: number;
    thresholdsPct: number[];
    notifyEmail: string | null;
  };
  spentOre: number;
  pctUsed: number;
  triggered: number[];
  periodMonth: string;
}
interface CostSummary {
  tenantId: string | null;
  from: string;
  to: string;
  granularity: "day" | "month";
  totalAmountOre: number;
  totalEvents: number;
  byCategory: Breakdown[];
  byModule: Breakdown[];
  byPeriod: TrendPoint[];
  budgets: BudgetStatus[];
}
interface TopTenants {
  from: string;
  to: string;
  top: Array<{ tenantId: string | null; amountOre: number; events: number }>;
}
interface EventRow {
  id: string;
  tenantId: string | null;
  category: string;
  subCategory: string | null;
  quantity: number;
  unit: string;
  amountOre: number;
  refType: string | null;
  refId: string | null;
  occurredAt: string;
}

function fmtKr(ore: number): string {
  return `kr ${(ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtInt(v: number): string {
  return new Intl.NumberFormat("nb-NO").format(Math.round(v));
}
function fmtMonth(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default function KostOgForbruk() {
  const qc = useQueryClient();
  const [granularity, setGranularity] = useState<"day" | "month">("day");
  const [days, setDays] = useState<number>(30);
  const [tenantId, setTenantId] = useState<string>("");
  const [drillCategory, setDrillCategory] = useState<Category | "">("");
  const [showDrill, setShowDrill] = useState(false);
  const [invoiceMonth, setInvoiceMonth] = useState<string>(fmtMonth(new Date()));

  const range = useMemo(() => {
    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
    return { from: from.toISOString(), to: to.toISOString() };
  }, [days]);

  const summaryQ = useQuery<CostSummary>({
    queryKey: ["tenant-cost-summary", tenantId, range.from, range.to, granularity],
    queryFn: async () => {
      const p = new URLSearchParams({ from: range.from, to: range.to, granularity });
      if (tenantId) p.set("tenantId", tenantId);
      const r = await fetch(`/api/admin/tenant-cost/summary?${p}`, { credentials: "include" });
      if (!r.ok) throw new Error("Kost-summary feilet");
      return r.json();
    },
  });

  const topQ = useQuery<TopTenants>({
    queryKey: ["tenant-cost-top", range.from, range.to],
    queryFn: async () => {
      const r = await fetch(`/api/admin/tenant-cost/top-tenants?from=${range.from}&to=${range.to}&limit=10`, { credentials: "include" });
      if (!r.ok) throw new Error("Top-tenants feilet");
      return r.json();
    },
    retry: false, // 403 for ikke-superadmin
  });

  const eventsQ = useQuery<{ events: EventRow[] }>({
    queryKey: ["tenant-cost-events", tenantId, drillCategory, range.from, range.to, showDrill],
    enabled: showDrill,
    queryFn: async () => {
      const p = new URLSearchParams({ from: range.from, to: range.to, limit: "200" });
      if (tenantId) p.set("tenantId", tenantId);
      if (drillCategory) p.set("category", drillCategory);
      const r = await fetch(`/api/admin/tenant-cost/events?${p}`, { credentials: "include" });
      if (!r.ok) throw new Error("Events feilet");
      return r.json();
    },
  });

  const budgetsQ = useQuery<{ budgets: BudgetStatus["budget"][] }>({
    queryKey: ["tenant-cost-budgets", tenantId],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (tenantId) p.set("tenantId", tenantId);
      const r = await fetch(`/api/admin/tenant-cost/budgets?${p}`, { credentials: "include" });
      if (!r.ok) throw new Error("Budsjetter feilet");
      return r.json();
    },
  });

  const upsertBudget = useMutation({
    mutationFn: async (body: {
      category: Category | null;
      monthlyBudgetOre: number;
      notifyEmail: string | null;
    }) => {
      const r = await fetch(`/api/admin/tenant-cost/budgets`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, tenantId: tenantId || undefined }),
      });
      if (!r.ok) throw new Error("Budsjett-lagring feilet");
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tenant-cost-budgets"] });
      qc.invalidateQueries({ queryKey: ["tenant-cost-summary"] });
    },
  });

  const deleteBudget = useMutation({
    mutationFn: async (id: string) => {
      const p = new URLSearchParams();
      if (tenantId) p.set("tenantId", tenantId);
      const r = await fetch(`/api/admin/tenant-cost/budgets/${id}?${p}`, { method: "DELETE", credentials: "include" });
      if (!r.ok) throw new Error("Sletting feilet");
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tenant-cost-budgets"] }),
  });

  const rollupNow = useMutation({
    mutationFn: async () => {
      const r = await fetch(`/api/admin/tenant-cost/rollup-run`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ daysBack: 7 }),
      });
      if (!r.ok) throw new Error("Roll-up feilet");
      return r.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tenant-cost-summary"] }),
  });

  const summary = summaryQ.data;
  const maxBar = useMemo(() => {
    const periods = summary?.byPeriod ?? [];
    return Math.max(1, ...periods.map((p) => p.amountOre));
  }, [summary]);

  const signInvoice = useMutation({
    mutationFn: async () => {
      const r = await fetch(`/api/admin/tenant-cost/invoice-link`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ yearMonth: invoiceMonth, tenantId: tenantId || undefined }),
      });
      if (!r.ok) {
        const t = await r.text();
        throw new Error(t || "Signering feilet");
      }
      return r.json() as Promise<{ url: string; expiresAt: number }>;
    },
    onSuccess: (data) => {
      // Trigg nedlasting umiddelbart i samme nettleser-fane.
      const a = document.createElement("a");
      a.href = data.url;
      a.download = "";
      document.body.appendChild(a);
      a.click();
      a.remove();
    },
  });

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Kost-attribusjon"]}
      pageTitle="Kost-attribusjon"
      pageSubtitle="Unified per-tenant kost pr. kategori. Brukes som SaaS-faktura-grunnlag og for budsjett-alarmer."
      nav={matrixcoreNav("kost-forbruk")}
      accent={accent}
      activeHub="matrixcore"
    >
      <Card title="Filter">
        <div className="flex flex-wrap gap-3 items-end">
          <label className="text-sm">
            <span className="block text-xs opacity-70">Tenant-ID (kun superadmin kan velge andre)</span>
            <input
              data-testid="input-tenant-id"
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              placeholder="(min tenant)"
              className="border rounded px-2 py-1 text-sm w-72 bg-transparent"
            />
          </label>
          <label className="text-sm">
            <span className="block text-xs opacity-70">Periode</span>
            <select
              data-testid="select-days"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="border rounded px-2 py-1 text-sm bg-transparent"
            >
              <option value={7}>Siste 7 dager</option>
              <option value={30}>Siste 30 dager</option>
              <option value={90}>Siste 90 dager</option>
              <option value={365}>Siste 12 måneder</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-xs opacity-70">Granularitet</span>
            <select
              data-testid="select-granularity"
              value={granularity}
              onChange={(e) => setGranularity(e.target.value as "day" | "month")}
              className="border rounded px-2 py-1 text-sm bg-transparent"
            >
              <option value="day">Dag</option>
              <option value="month">Måned</option>
            </select>
          </label>
          <button
            data-testid="button-rollup-now"
            onClick={() => rollupNow.mutate()}
            disabled={rollupNow.isPending}
            className="border rounded px-3 py-1 text-sm opacity-80 hover:opacity-100"
            title="Re-aggregér siste 7 dager (superadmin)"
          >
            {rollupNow.isPending ? "Kjører…" : "Re-aggregér"}
          </button>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-3">
        <Card title="Total kost">
          <div data-testid="text-total-cost" className="text-2xl font-semibold">
            {summary ? fmtKr(summary.totalAmountOre) : "—"}
          </div>
          <div className="text-xs opacity-60">{summary ? `${fmtInt(summary.totalEvents)} events` : ""}</div>
        </Card>
        {(["ai", "email", "sms", "storage"] as const).map((cat) => {
          const c = summary?.byCategory.find((b) => b.category === cat);
          return (
            <Card key={cat} title={cat.toUpperCase()}>
              <div data-testid={`text-cat-${cat}`} className="text-xl font-semibold">{c ? fmtKr(c.amountOre) : "kr 0,00"}</div>
              <div className="text-xs opacity-60">{c ? `${fmtInt(c.events)} events · ${fmtInt(c.quantity)} ${cat === "ai" ? "tokens" : cat === "storage" ? "bytes" : "stk"}` : ""}</div>
            </Card>
          );
        })}
      </div>

      <Card title="Trend">
        {!summary || summary.byPeriod.length === 0 ? (
          <div className="text-sm opacity-60">Ingen data i perioden ennå. Roll-up-jobben kjører nattlig.</div>
        ) : (
          <div className="flex items-end gap-1 h-40" data-testid="chart-trend">
            {summary.byPeriod.map((p, i) => {
              const h = Math.round((p.amountOre / maxBar) * 100);
              return (
                <div key={i} className="flex-1 min-w-[6px] bg-amber-500/60 rounded-t" style={{ height: `${Math.max(2, h)}%` }} title={`${p.period.slice(0, 10)}: ${fmtKr(p.amountOre)}`} />
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
        <Card title="Pr. kategori">
          <table className="w-full text-sm">
            <thead className="opacity-70 text-xs">
              <tr><th className="text-left">Kategori</th><th className="text-right">Events</th><th className="text-right">Kost</th><th></th></tr>
            </thead>
            <tbody>
              {(summary?.byCategory ?? []).map((b) => (
                <tr key={b.category} className="border-t border-white/10">
                  <td className="py-1">{b.category}</td>
                  <td className="py-1 text-right">{fmtInt(b.events)}</td>
                  <td className="py-1 text-right">{fmtKr(b.amountOre)}</td>
                  <td className="py-1 text-right">
                    <button
                      data-testid={`button-drill-${b.category}`}
                      className="text-xs underline opacity-70 hover:opacity-100"
                      onClick={() => { setDrillCategory(b.category as Category); setShowDrill(true); }}
                    >Drill-down</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Pr. modul (sub-kategori)">
          <table className="w-full text-sm">
            <thead className="opacity-70 text-xs">
              <tr><th className="text-left">Modul</th><th className="text-right">Events</th><th className="text-right">Kost</th></tr>
            </thead>
            <tbody>
              {(summary?.byModule ?? []).slice(0, 15).map((b) => (
                <tr key={b.category} className="border-t border-white/10">
                  <td className="py-1">{b.category}</td>
                  <td className="py-1 text-right">{fmtInt(b.events)}</td>
                  <td className="py-1 text-right">{fmtKr(b.amountOre)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Budsjetter & alarmer">
        <p className="text-xs opacity-70 mb-2">
          Sett månedlig budsjett (NOK) pr. kategori. Varsler sendes nattlig til notify-epost ved 80% og 100% bruk.
          Tom kategori = totalbudsjett.
        </p>
        <table className="w-full text-sm">
          <thead className="opacity-70 text-xs">
            <tr>
              <th className="text-left">Kategori</th>
              <th className="text-right">Budsjett</th>
              <th className="text-right">Brukt denne mnd</th>
              <th className="text-left">Notify</th>
              <th className="text-left">Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(summary?.budgets ?? []).map((s) => (
              <tr key={s.budget.id} className="border-t border-white/10">
                <td className="py-1">{s.budget.category ?? "Total"}</td>
                <td className="py-1 text-right">{fmtKr(s.budget.monthlyBudgetOre)}</td>
                <td className="py-1 text-right">{fmtKr(s.spentOre)} ({Math.round(s.pctUsed)} %)</td>
                <td className="py-1">{s.budget.notifyEmail ?? "—"}</td>
                <td className="py-1">
                  {s.triggered.length > 0
                    ? <span className="text-amber-400 font-semibold" data-testid={`status-budget-${s.budget.id}`}>Triggered: {s.triggered.join("/")}%</span>
                    : <span className="opacity-60">OK</span>}
                </td>
                <td className="py-1 text-right">
                  <button
                    data-testid={`button-delete-budget-${s.budget.id}`}
                    className="text-xs underline opacity-70 hover:opacity-100"
                    onClick={() => deleteBudget.mutate(s.budget.id)}
                  >Slett</button>
                </td>
              </tr>
            ))}
            {(budgetsQ.data?.budgets ?? [])
              .filter((b) => !(summary?.budgets ?? []).some((s) => s.budget.id === b.id))
              .map((b) => (
                <tr key={b.id} className="border-t border-white/10 opacity-60">
                  <td className="py-1">{b.category ?? "Total"}</td>
                  <td className="py-1 text-right">{fmtKr(b.monthlyBudgetOre)}</td>
                  <td className="py-1 text-right">—</td>
                  <td className="py-1">{b.notifyEmail ?? "—"}</td>
                  <td className="py-1">(venter data)</td>
                  <td className="py-1 text-right">
                    <button
                      data-testid={`button-delete-budget-${b.id}`}
                      className="text-xs underline opacity-70 hover:opacity-100"
                      onClick={() => deleteBudget.mutate(b.id)}
                    >Slett</button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        <BudgetForm onSubmit={(v) => upsertBudget.mutate(v)} pending={upsertBudget.isPending} />
      </Card>

      <Card title="Faktura-eksport (CSV)">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="block text-xs opacity-70">Måned (YYYY-MM)</span>
            <input
              data-testid="input-invoice-month"
              value={invoiceMonth}
              onChange={(e) => setInvoiceMonth(e.target.value)}
              className="border rounded px-2 py-1 text-sm bg-transparent w-32"
            />
          </label>
          <button
            data-testid="link-invoice-csv"
            onClick={() => signInvoice.mutate()}
            disabled={signInvoice.isPending}
            className="border rounded px-3 py-1 text-sm opacity-80 hover:opacity-100"
          >{signInvoice.isPending ? "Genererer lenke…" : "Last ned CSV (signert lenke, 10 min)"}</button>
          <span className="text-xs opacity-60">Inneholder en rad pr. (kategori, modul) + TOTAL. Lenken er signert og tidsbegrenset.</span>
          {signInvoice.error ? (
            <span className="text-xs text-red-400">Feil: {(signInvoice.error as Error).message}</span>
          ) : null}
        </div>
      </Card>

      {showDrill && (
        <Card title={`Drill-down: ${drillCategory || "alle"}`}>
          <div className="flex justify-between mb-2">
            <span className="text-xs opacity-70">Viser inntil 200 nyeste events for perioden.</span>
            <button
              data-testid="button-close-drill"
              className="text-xs underline opacity-70 hover:opacity-100"
              onClick={() => setShowDrill(false)}
            >Lukk</button>
          </div>
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-xs">
              <thead className="opacity-70">
                <tr>
                  <th className="text-left">Tid</th>
                  <th className="text-left">Kategori</th>
                  <th className="text-left">Modul</th>
                  <th className="text-right">Mengde</th>
                  <th className="text-right">Kost</th>
                  <th className="text-left">Ref</th>
                </tr>
              </thead>
              <tbody>
                {(eventsQ.data?.events ?? []).map((e) => (
                  <tr key={e.id} className="border-t border-white/10" data-testid={`row-event-${e.id}`}>
                    <td className="py-1">{new Date(e.occurredAt).toLocaleString("nb-NO")}</td>
                    <td className="py-1">{e.category}</td>
                    <td className="py-1">{e.subCategory ?? "—"}</td>
                    <td className="py-1 text-right">{fmtInt(e.quantity)} {e.unit}</td>
                    <td className="py-1 text-right">{fmtKr(e.amountOre)}</td>
                    <td className="py-1 opacity-70">{e.refType ? `${e.refType}:${(e.refId ?? "").slice(0, 8)}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {topQ.data && topQ.data.top.length > 0 && (
        <Card title="Top-10 dyreste tenants (kun superadmin)">
          <table className="w-full text-sm">
            <thead className="opacity-70 text-xs">
              <tr><th className="text-left">Tenant-ID</th><th className="text-right">Events</th><th className="text-right">Kost</th></tr>
            </thead>
            <tbody>
              {topQ.data.top.map((t, i) => (
                <tr key={i} className="border-t border-white/10" data-testid={`row-top-${i}`}>
                  <td className="py-1 font-mono text-xs">{t.tenantId ?? "(ikke-attribuert)"}</td>
                  <td className="py-1 text-right">{fmtInt(t.events)}</td>
                  <td className="py-1 text-right">{fmtKr(t.amountOre)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </NerveShell>
  );
}

function BudgetForm(props: {
  pending: boolean;
  onSubmit: (v: { category: Category | null; monthlyBudgetOre: number; notifyEmail: string | null }) => void;
}) {
  const [category, setCategory] = useState<Category | "total">("total");
  const [amountKr, setAmountKr] = useState<string>("500");
  const [email, setEmail] = useState<string>("");
  return (
    <form
      className="flex flex-wrap items-end gap-3 mt-3 pt-3 border-t border-white/10"
      onSubmit={(e) => {
        e.preventDefault();
        const ore = Math.round(Number(amountKr) * 100);
        if (!Number.isFinite(ore) || ore < 0) return;
        props.onSubmit({
          category: category === "total" ? null : category,
          monthlyBudgetOre: ore,
          notifyEmail: email.trim() || null,
        });
      }}
    >
      <label className="text-sm">
        <span className="block text-xs opacity-70">Kategori</span>
        <select
          data-testid="select-budget-category"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "total")}
          className="border rounded px-2 py-1 text-sm bg-transparent"
        >
          <option value="total">Total (alle kategorier)</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label className="text-sm">
        <span className="block text-xs opacity-70">Budsjett (NOK / måned)</span>
        <input
          data-testid="input-budget-amount"
          value={amountKr}
          onChange={(e) => setAmountKr(e.target.value)}
          className="border rounded px-2 py-1 text-sm bg-transparent w-32"
        />
      </label>
      <label className="text-sm">
        <span className="block text-xs opacity-70">Varsel-epost</span>
        <input
          data-testid="input-budget-email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="admin@kunde.no"
          className="border rounded px-2 py-1 text-sm bg-transparent w-64"
        />
      </label>
      <button
        data-testid="button-save-budget"
        type="submit"
        disabled={props.pending}
        className="border rounded px-3 py-1 text-sm opacity-80 hover:opacity-100"
      >{props.pending ? "Lagrer…" : "Lagre budsjett"}</button>
    </form>
  );
}
