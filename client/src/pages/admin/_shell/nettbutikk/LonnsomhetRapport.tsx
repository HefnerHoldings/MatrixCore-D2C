// Task #2373 — Lønnsomhetsmotor Fase 2: rapport-side.
//
// Tabs: Produkter / Kanaler / Fulfillment / Margin-erosjon / Retur-tap.
// Filter: dag-vindu, front, brand, kanal, fulfillment-metode, syklus.
// Produkter-tab: Top 10 / Bunn 10 + tabell, hver rad lenker til
// pris-kalkulatoren (Fase 1) for det produktet.
// Erosjon-tab: SVG-linjegraf av estimert vs. faktisk margin pr. dag.
// CSV-eksport via /api/admin/profit-engine/report/export.csv.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { apiRequest } from "@/lib/queryClient";
import { formatCurrency } from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";

type TabKey = "produkter" | "kanaler" | "fulfillment" | "erosjon" | "retur";

interface ProductRow {
  product_id: string | null; name: string; slug: string | null;
  units_sold: number; order_count: number;
  revenue: number; cost: number; margin: number;
  avg_margin_pct: string; return_cost: number;
  estimated_margin: number; diff_vs_estimate: number;
  // Task #3100 — true når products.cost_price_ore ikke er satt; UI
  // viser "Mangler innkjøpspris"-advarsel i stedet for falskt 100%-tall.
  missing_cost_price?: boolean;
}
interface ChannelRow {
  channel: string | null; cycle_bucket: string | null; order_count: number;
  revenue: number; cost: number; margin: number; avg_margin_pct: string;
  marketing_cac: number; return_cost: number;
}
interface FulfillmentRow {
  fulfillment_method: string | null; order_count: number; revenue: number;
  fulfillment_total: number; margin: number; avg_margin_pct: string;
}
interface ErosionRow {
  day: string; actual_margin: number; estimated_margin: number;
  avg_actual_pct: string; avg_estimated_pct: string; order_count: number;
}
interface ReturnRow {
  product_id: string | null; name: string; slug: string | null;
  return_cost: number; return_reserve: number; order_count: number; orders_with_return: number;
}
interface FilterMeta {
  fronts: Array<{ id: string; name: string; slug: string }>;
  brands: Array<{ id: string; name: string; slug: string }>;
}

const NOK = (n: number | null | undefined) => formatCurrency(n ?? 0, "NOK");

export default function LonnsomhetRapport() {
  // Task #2389 — Husk valgt tidsrom mellom besøk via lagret per-bruker
  // preferanse på admin-profilen (`dashboardPeriodDays`). Initialverdien
  // tas fra `useAdminMe`; ved endring lagres valget med en debounce.
  const { user } = useAdminMe();
  const [tab, setTab] = useState<TabKey>("produkter");
  const [days, setDays] = useState<number>(user?.dashboardPeriodDays ?? 30);
  const adoptedFromProfileRef = useRef(false);
  useEffect(() => {
    if (adoptedFromProfileRef.current) return;
    if (user && typeof user.dashboardPeriodDays === "number") {
      setDays(user.dashboardPeriodDays);
      adoptedFromProfileRef.current = true;
    } else if (user) {
      adoptedFromProfileRef.current = true;
    }
  }, [user]);
  useEffect(() => {
    if (!adoptedFromProfileRef.current) return;
    if (!user) return;
    if ((user.dashboardPeriodDays ?? null) === days) return;
    const handle = window.setTimeout(() => {
      apiRequest("PATCH", "/api/admin/me/display-preferences", {
        dashboardPeriodDays: days,
      }).catch(() => {
        /* ignorér feil — neste lagring prøver igjen */
      });
    }, 500);
    return () => window.clearTimeout(handle);
  }, [days, user]);
  const [frontId, setFrontId] = useState("");
  const [brandId, setBrandId] = useState("");
  const [channel, setChannel] = useState("");
  const [fulfillment, setFulfillment] = useState("");
  const [cycle, setCycle] = useState("");

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    p.set("days", String(days));
    if (frontId) p.set("frontId", frontId);
    if (brandId) p.set("brandId", brandId);
    if (channel) p.set("channel", channel);
    if (fulfillment) p.set("fulfillmentMethod", fulfillment);
    if (cycle) p.set("cycle", cycle);
    return p.toString();
  }, [days, frontId, brandId, channel, fulfillment, cycle]);

  const filters = useQuery<FilterMeta>({
    queryKey: ["pe-report-filters"],
    queryFn: () => apiRequest("GET", `/api/admin/profit-engine/report/filters`).then((r) => r.json()),
  });
  const products = useQuery({
    queryKey: ["pe-report-products", qs],
    enabled: tab === "produkter",
    queryFn: () => apiRequest("GET", `/api/admin/profit-engine/report/products?${qs}`).then((r) => r.json()),
  });
  const channels = useQuery({
    queryKey: ["pe-report-channels", qs],
    enabled: tab === "kanaler",
    queryFn: () => apiRequest("GET", `/api/admin/profit-engine/report/channels?${qs}`).then((r) => r.json()),
  });
  const fulfillmentQ = useQuery({
    queryKey: ["pe-report-fulfillment", qs],
    enabled: tab === "fulfillment",
    queryFn: () => apiRequest("GET", `/api/admin/profit-engine/report/fulfillment?${qs}`).then((r) => r.json()),
  });
  const erosion = useQuery({
    queryKey: ["pe-report-erosion", qs],
    enabled: tab === "erosjon",
    queryFn: () => apiRequest("GET", `/api/admin/profit-engine/report/erosion?${qs}`).then((r) => r.json()),
  });
  const returnsQ = useQuery({
    queryKey: ["pe-report-returns", qs],
    enabled: tab === "retur",
    queryFn: () => apiRequest("GET", `/api/admin/profit-engine/report/returns?${qs}`).then((r) => r.json()),
  });

  const csvHref = `/api/admin/profit-engine/report/export.csv?${qs}`;

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }} data-testid="page-lonnsomhet-rapport">
      <header style={{ marginBottom: 16, display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24 }}>Lønnsomhets-rapport</h1>
          <p style={{ margin: "4px 0 0", color: "var(--muted-foreground, #888)" }}>
            Faktisk margin per ordre, snapshot ved fulfillment + retur. Periode: siste {days} dager.
          </p>
        </div>
        <a
          href={csvHref}
          data-testid="link-export-csv"
          style={{ padding: "8px 14px", border: "1px solid var(--border, #333)", borderRadius: 6, textDecoration: "none" }}
        >
          Eksporter CSV
        </a>
      </header>

      <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <Filter label="Periode">
          <select value={days} onChange={(e) => setDays(parseInt(e.target.value, 10))} data-testid="select-period">
            <option value={7}>7 dager</option>
            <option value={30}>30 dager</option>
            <option value={90}>90 dager</option>
            <option value={365}>365 dager</option>
          </select>
        </Filter>
        <Filter label="Front">
          <select value={frontId} onChange={(e) => setFrontId(e.target.value)} data-testid="select-front">
            <option value="">Alle</option>
            {(filters.data?.fronts ?? []).map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
        </Filter>
        <Filter label="Brand">
          <select value={brandId} onChange={(e) => setBrandId(e.target.value)} data-testid="select-brand">
            <option value="">Alle</option>
            {(filters.data?.brands ?? []).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </Filter>
        <Filter label="Kanal">
          <select value={channel} onChange={(e) => setChannel(e.target.value)} data-testid="select-channel">
            <option value="">Alle</option>
            <option value="b2c">B2C</option>
            <option value="subscription">Abonnement</option>
            <option value="b2b">B2B</option>
            <option value="campaign">Kampanje</option>
          </select>
        </Filter>
        <Filter label="Syklus">
          <select value={cycle} onChange={(e) => setCycle(e.target.value)} data-testid="select-cycle">
            <option value="">Alle</option>
            <option value="1">Første ordre</option>
            <option value="2+">Fornyelse (2+)</option>
            <option value="none">Engangs</option>
          </select>
        </Filter>
        <Filter label="Fulfillment">
          <select value={fulfillment} onChange={(e) => setFulfillment(e.target.value)} data-testid="select-fulfillment">
            <option value="">Alle</option>
            <option value="own_warehouse">Eget lager</option>
            <option value="threepl">3PL</option>
            <option value="dropship_supplier">Dropship leverandør</option>
            <option value="dropship_production">Dropship produksjon</option>
            <option value="cross_dock">Cross-dock</option>
          </select>
        </Filter>
      </div>

      <nav style={{ display: "flex", gap: 4, borderBottom: "1px solid var(--border, #333)", marginBottom: 16 }}>
        {([
          ["produkter", "Produkter"],
          ["kanaler", "Kanaler"],
          ["fulfillment", "Fulfillment"],
          ["erosjon", "Margin-erosjon"],
          ["retur", "Retur-tap"],
        ] as Array<[TabKey, string]>).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            data-testid={`tab-${k}`}
            style={{
              padding: "8px 14px",
              background: tab === k ? "var(--accent, #d4af37)" : "transparent",
              color: tab === k ? "#000" : "inherit",
              border: "none",
              borderBottom: tab === k ? "2px solid var(--accent, #d4af37)" : "2px solid transparent",
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "produkter" && (
        <Section loading={products.isLoading} error={products.error}>
          {(products.data?.missingCostPriceCount ?? 0) > 0 && (
            <div
              data-testid="banner-missing-cost-price"
              style={{
                marginBottom: 16,
                padding: "10px 14px",
                background: "#3a2a10",
                border: "1px solid #a06a1a",
                borderRadius: 6,
                color: "#f5d28b",
                fontSize: 13,
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <strong>Mangler innkjøpspris:</strong>
              <span>
                {products.data?.missingCostPriceCount} produkt(er) i denne perioden har ingen innkjøpspris.
                Marginene under er ikke til å stole på før dette er rettet.
              </span>
            </div>
          )}
          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "1fr 1fr", marginBottom: 16 }}>
            <ProductSummary
              title="Topp 10 lønnsomme"
              rows={products.data?.top10 ?? []}
              testId="table-top10"
            />
            <ProductSummary
              title="Bunn 10 (lavest margin)"
              rows={products.data?.bottom10 ?? []}
              testId="table-bottom10"
              negative
            />
          </div>
          <ProductTable rows={products.data?.products ?? []} />
        </Section>
      )}
      {tab === "kanaler" && (
        <Section loading={channels.isLoading} error={channels.error}>
          <Table
            testId="table-kanaler"
            cols={["Kanal", "Syklus", "Ordre", "Omsetning", "Margin", "Margin %", "Marketing CAC", "Retur-kost"]}
            rows={(channels.data?.channels ?? []).map((r: ChannelRow) => [
              r.channel ?? "(ukjent)", r.cycle_bucket ?? "—",
              r.order_count, NOK(r.revenue), NOK(r.margin), `${r.avg_margin_pct ?? "0"} %`,
              NOK(r.marketing_cac), NOK(r.return_cost),
            ])}
          />
        </Section>
      )}
      {tab === "fulfillment" && (
        <Section loading={fulfillmentQ.isLoading} error={fulfillmentQ.error}>
          <Table
            testId="table-fulfillment"
            cols={["Metode", "Ordre", "Omsetning", "Frakt + fulfillment", "Margin", "Margin %"]}
            rows={(fulfillmentQ.data?.fulfillment ?? []).map((r: FulfillmentRow) => [
              r.fulfillment_method ?? "(ukjent)", r.order_count, NOK(r.revenue),
              NOK(r.fulfillment_total), NOK(r.margin), `${r.avg_margin_pct ?? "0"} %`,
            ])}
          />
        </Section>
      )}
      {tab === "erosjon" && (
        <Section loading={erosion.isLoading} error={erosion.error}>
          <ErosionGraph rows={erosion.data?.erosion ?? []} />
          <Table
            testId="table-erosjon"
            cols={["Dag", "Ordre", "Estimert margin", "Faktisk margin", "Diff", "Estimert %", "Faktisk %"]}
            rows={(erosion.data?.erosion ?? []).map((r: ErosionRow) => [
              r.day, r.order_count, NOK(r.estimated_margin), NOK(r.actual_margin),
              NOK(r.actual_margin - r.estimated_margin), `${r.avg_estimated_pct ?? "0"} %`,
              `${r.avg_actual_pct ?? "0"} %`,
            ])}
          />
        </Section>
      )}
      {tab === "retur" && (
        <Section loading={returnsQ.isLoading} error={returnsQ.error}>
          <Table
            testId="table-retur"
            cols={["Produkt", "Ordre", "Ordre med retur", "Retur-reserve", "Faktisk retur-kost"]}
            rows={(returnsQ.data?.returns ?? []).map((r: ReturnRow) => [
              r.name, r.order_count, r.orders_with_return, NOK(r.return_reserve), NOK(r.return_cost),
            ])}
          />
        </Section>
      )}
    </div>
  );
}

function Filter({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
      <span style={{ color: "var(--muted-foreground, #888)" }}>{label}</span>
      {children}
    </label>
  );
}

function ProductSummary({ title, rows, testId, negative }: {
  title: string; rows: ProductRow[]; testId: string; negative?: boolean;
}) {
  return (
    <div data-testid={testId} style={{
      border: "1px solid var(--border, #333)", borderRadius: 8, padding: 12,
    }}>
      <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>{title}</h3>
      {rows.length === 0 ? (
        <div style={{ color: "var(--muted-foreground, #888)", fontSize: 13 }}>Ingen data.</div>
      ) : (
        <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13 }}>
          {rows.map((r) => (
            <li key={r.product_id ?? r.name} style={{ marginBottom: 4 }}>
              {r.product_id ? (
                <Link
                  href={`/admin/nettbutikk/pris-kalkulator?productId=${r.product_id}`}
                  data-testid={`link-pris-${r.product_id}`}
                  style={{ color: "inherit", textDecoration: "underline" }}
                >
                  {r.name}
                </Link>
              ) : r.name}
              {" — "}
              {r.missing_cost_price ? (
                <span
                  data-testid={`text-missing-cost-${r.product_id ?? r.name}`}
                  style={{ color: "#f5d28b" }}
                >
                  Mangler innkjøpspris
                </span>
              ) : (
                <>
                  <strong style={{ color: negative ? "#a01a3a" : "inherit" }}>{NOK(r.margin)}</strong>
                  {" "}({r.avg_margin_pct ?? "0"}%)
                </>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ProductTable({ rows }: { rows: ProductRow[] }) {
  if (rows.length === 0) {
    return <div style={{ padding: 16, color: "var(--muted-foreground, #888)" }}>Ingen data for valgt periode.</div>;
  }
  return (
    <div style={{ overflowX: "auto" }} data-testid="table-produkter">
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead>
          <tr>
            {["Produkt", "Antall", "Ordre", "Omsetning", "Kost", "Margin", "Margin %", "Retur-kost", "Estimat-diff", ""].map((c) => (
              <th key={c} style={{ textAlign: "left", borderBottom: "1px solid var(--border, #333)", padding: "8px 6px" }}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const missing = !!r.missing_cost_price;
            const warn = missing
              ? { background: "rgba(160, 106, 26, 0.12)" }
              : undefined;
            return (
              <tr
                key={r.product_id ?? i}
                data-testid={`row-product-${r.product_id ?? i}`}
                style={warn}
              >
                <td style={{ padding: 6 }}>
                  {r.name}
                  {missing && (
                    <span
                      data-testid={`badge-missing-cost-${r.product_id ?? i}`}
                      style={{
                        marginLeft: 8,
                        padding: "1px 6px",
                        borderRadius: 4,
                        background: "#a06a1a",
                        color: "#fff",
                        fontSize: 11,
                      }}
                    >
                      Mangler innkjøpspris
                    </span>
                  )}
                </td>
                <td style={{ padding: 6 }}>{r.units_sold}</td>
                <td style={{ padding: 6 }}>{r.order_count}</td>
                <td style={{ padding: 6 }}>{NOK(r.revenue)}</td>
                <td style={{ padding: 6 }}>{missing ? "—" : NOK(r.cost)}</td>
                <td style={{ padding: 6 }}>{missing ? "—" : NOK(r.margin)}</td>
                <td style={{ padding: 6 }}>{missing ? "—" : `${r.avg_margin_pct ?? "0"} %`}</td>
                <td style={{ padding: 6 }}>{NOK(r.return_cost)}</td>
                <td style={{ padding: 6 }}>{missing ? "—" : NOK(r.diff_vs_estimate)}</td>
                <td style={{ padding: 6 }}>
                  {r.product_id && (
                    missing ? (
                      <Link
                        href={`/admin/nettbutikk/produkt-master?productId=${r.product_id}`}
                        data-testid={`link-fix-cost-${r.product_id}`}
                        style={{ color: "#f5d28b", textDecoration: "underline", fontSize: 12 }}
                      >
                        Fyll inn i PIM
                      </Link>
                    ) : (
                      <Link
                        href={`/admin/nettbutikk/pris-kalkulator?productId=${r.product_id}`}
                        data-testid={`link-pris-kalk-${r.product_id}`}
                        style={{ color: "inherit", textDecoration: "underline", fontSize: 12 }}
                      >
                        Pris-kalk
                      </Link>
                    )
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ErosionGraph({ rows }: { rows: ErosionRow[] }) {
  if (rows.length === 0) {
    return <div style={{ padding: 16, color: "var(--muted-foreground, #888)" }}>Ingen data å visualisere.</div>;
  }
  const W = 800, H = 220, P = 32;
  const maxY = Math.max(1, ...rows.map((r) => Math.max(Number(r.actual_margin), Number(r.estimated_margin))));
  const minY = Math.min(0, ...rows.map((r) => Math.min(Number(r.actual_margin), Number(r.estimated_margin))));
  const range = maxY - minY || 1;
  const xStep = (W - P * 2) / Math.max(1, rows.length - 1);
  const y = (v: number) => H - P - ((v - minY) / range) * (H - P * 2);
  const path = (key: "actual_margin" | "estimated_margin") =>
    rows.map((r, i) => `${i === 0 ? "M" : "L"} ${P + i * xStep},${y(Number(r[key] ?? 0))}`).join(" ");
  return (
    <div data-testid="graph-erosjon" style={{ marginBottom: 16 }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} style={{ background: "var(--card, #111)", borderRadius: 8 }}>
        <line x1={P} y1={y(0)} x2={W - P} y2={y(0)} stroke="#444" strokeDasharray="4 4" />
        <path d={path("estimated_margin")} fill="none" stroke="#888" strokeWidth={2} />
        <path d={path("actual_margin")} fill="none" stroke="#d4af37" strokeWidth={2} />
        {rows.map((r, i) => (
          <g key={r.day}>
            <circle cx={P + i * xStep} cy={y(Number(r.actual_margin))} r={3} fill="#d4af37" />
            <circle cx={P + i * xStep} cy={y(Number(r.estimated_margin))} r={3} fill="#888" />
          </g>
        ))}
        <text x={P} y={H - 8} fill="#888" fontSize={11}>{rows[0].day}</text>
        <text x={W - P} y={H - 8} fill="#888" fontSize={11} textAnchor="end">{rows[rows.length - 1].day}</text>
      </svg>
      <div style={{ display: "flex", gap: 16, fontSize: 12, color: "var(--muted-foreground, #888)", marginTop: 4 }}>
        <span><span style={{ display: "inline-block", width: 12, height: 2, background: "#d4af37", verticalAlign: "middle" }} /> Faktisk margin</span>
        <span><span style={{ display: "inline-block", width: 12, height: 2, background: "#888", verticalAlign: "middle" }} /> Estimert margin</span>
      </div>
    </div>
  );
}

function Section({ loading, error, children }: { loading: boolean; error: unknown; children: React.ReactNode }) {
  if (loading) return <div style={{ padding: 16 }}>Laster…</div>;
  if (error) return <div style={{ padding: 16, color: "#a01a3a" }}>Klarte ikke å laste data.</div>;
  return <>{children}</>;
}

function Table({ cols, rows, testId }: { cols: string[]; rows: Array<Array<string | number>>; testId: string }) {
  if (rows.length === 0) {
    return <div style={{ padding: 16, color: "var(--muted-foreground, #888)" }}>Ingen data for valgt periode.</div>;
  }
  return (
    <div style={{ overflowX: "auto" }} data-testid={testId}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c} style={{ textAlign: "left", borderBottom: "1px solid var(--border, #333)", padding: "8px 6px" }}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} data-testid={`row-${testId}-${i}`}>
              {row.map((v, j) => (
                <td key={j} style={{ padding: "6px", borderBottom: "1px solid var(--border, #1a1a1a)" }}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
