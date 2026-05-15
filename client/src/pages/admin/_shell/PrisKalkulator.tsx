// Task #2372 — Pris-kalkulator (Lønnsomhetsmotor Fase 1).
//
// Velg produkt + scenario (kanal/fulfillment/syklus), se kost-stack live,
// foreslå pris fra mål-margin eller margin fra ønsket pris, og 12-mnd abo-
// forhåndsvisning. Alle øre-felter formatteres som kr.
//
// Task #2374 — Fase 3: LTV-panel under hovedoppslaget viser observert
// LTV pr. segment, max-CAC og status (no_data/low_confidence/ok).
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

interface LtvAdjusted {
  segmentKey: string;
  ltvOre: number;
  avgOrdersPerLifetime: number;
  avgOrderValueOre: number;
  totalCogsOre: number;
  maxAllowedCacOre: number;
  confidence: number;
  status: "ok" | "no_data" | "low_confidence";
}

interface ScenarioObj {
  channel: string;
  fulfillmentMethod: string;
  cycleIndex: number | null;
  shippingZone?: string;
  paymentMethod?: { provider: string; scheme: string; currency: string };
}

function LtvPanel({ productId, scenarioObj }: { productId: string; scenarioObj: ScenarioObj }) {
  const [segmentKey, setSegmentKey] = useState("b2c-active");
  const [targetMargin, setTargetMargin] = useState("50");
  const SEGMENTS = ["b2c-active", "b2c-churned", "b2b-vip", "b2b-standard", "subscription-cycle1", "subscription-cycle3plus"];
  const ltvQ = useQuery({
    queryKey: ["pe-ltv-cac", productId, segmentKey, targetMargin, JSON.stringify(scenarioObj)],
    queryFn: async () => {
      const res = await apiRequest("POST", "/api/admin/profit-engine/ltv-adjusted-cac", {
        productId,
        segmentKey,
        scenario: scenarioObj,
        targetMarginPct: Number(targetMargin),
      });
      return (await res.json()) as LtvAdjusted;
    },
    enabled: !!productId,
  });
  const inputStyle: React.CSSProperties = {
    background: "#111", color: "#eee", border: "1px solid #444", padding: "6px 8px", borderRadius: 4, width: "100%",
  };
  return (
    <section style={{ marginTop: 24 }} data-testid="panel-ltv">
      <h2 style={{ fontSize: 16, color: "#d4af37", marginBottom: 8 }}>LTV-justert CAC-tak</h2>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 12 }}>
        <label style={{ fontSize: 12 }}>
          Segment
          <select data-testid="select-ltv-segment" value={segmentKey} onChange={(e) => setSegmentKey(e.target.value)} style={inputStyle}>
            {SEGMENTS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12 }}>
          Mål-margin (%)
          <input data-testid="input-ltv-margin" value={targetMargin} onChange={(e) => setTargetMargin(e.target.value)} style={inputStyle} />
        </label>
      </div>
      {ltvQ.data && (
        <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a", padding: 12, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, color: "#888" }}>LTV (forventet inntekt)</div>
            <div data-testid="text-ltv-value" style={{ fontSize: 18 }}>{(ltvQ.data.ltvOre / 100).toFixed(0)} kr</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#888" }}>Snitt ordre/livsløp</div>
            <div data-testid="text-ltv-orders" style={{ fontSize: 18 }}>{ltvQ.data.avgOrdersPerLifetime.toFixed(2)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#888" }}>Maks tillatt CAC</div>
            <div data-testid="text-ltv-max-cac" style={{ fontSize: 18, color: "#d4af37" }}>{(ltvQ.data.maxAllowedCacOre / 100).toFixed(0)} kr</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#888" }}>Konfidens / status</div>
            <div data-testid="text-ltv-status" style={{ fontSize: 14, color: ltvQ.data.status === "no_data" ? "#a01a3a" : ltvQ.data.status === "low_confidence" ? "#eab308" : "#10b981" }}>
              {(ltvQ.data.confidence * 100).toFixed(0)} % — {ltvQ.data.status}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

interface ProductRow {
  id: string;
  name: string;
  slug: string;
  basePriceOre: number | null;
}

interface CostStackLine {
  componentType: string;
  amountOre: number;
  source: string;
  detail?: string;
  fromFallback?: boolean;
}

interface CostStack {
  productId: string;
  lines: CostStackLine[];
  totalCostOre: number;
  fellBackToProductEconomics: boolean;
  warnings: string[];
}

interface RuleEval {
  rule: { id: string; severity: string; minMarginPct: string | null; minPriceOre: number | null; notes: string | null };
  violated: boolean;
  reason: string;
}

interface CycleRow {
  cycleIndex: number;
  costStack: CostStack;
  suggestedPriceOre: number;
  marginOre: number;
}

const CHANNELS = ["b2c", "b2b", "subscription", "pos", "all"] as const;
const FULFILLMENTS = ["own_warehouse", "third_party_3pl", "dropship", "cross_dock", "all"] as const;

function formatKr(ore: number): string {
  return (ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " kr";
}

async function getJson<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return res.json() as Promise<T>;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await apiRequest("POST", url, body);
  return res.json() as Promise<T>;
}

export default function PrisKalkulator() {
  const [productId, setProductId] = useState<string>("");
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>("b2c");
  const [fulfillment, setFulfillment] = useState<(typeof FULFILLMENTS)[number]>("own_warehouse");
  const [cycleIndex, setCycleIndex] = useState<string>("");
  const [shippingZone, setShippingZone] = useState("");
  const [pspProvider, setPspProvider] = useState("");
  const [pspScheme, setPspScheme] = useState("card");
  const [targetMarginPct, setTargetMarginPct] = useState("40");
  const [overridePriceKr, setOverridePriceKr] = useState("");

  const productsQ = useQuery({
    queryKey: ["pe-products"],
    queryFn: () => getJson<{ products: ProductRow[] }>("/api/admin/products?limit=500"),
  });

  const scenarioParams = useMemo(() => {
    const p = new URLSearchParams();
    p.set("channel", channel);
    p.set("fulfillmentMethod", fulfillment);
    if (cycleIndex) p.set("cycleIndex", cycleIndex);
    if (shippingZone) p.set("shippingZone", shippingZone);
    if (pspProvider) {
      p.set("pspProvider", pspProvider);
      p.set("pspScheme", pspScheme);
    }
    return p.toString();
  }, [channel, fulfillment, cycleIndex, shippingZone, pspProvider, pspScheme]);

  const stackQ = useQuery({
    queryKey: ["pe-cost-stack", productId, scenarioParams],
    queryFn: () => getJson<{ costStack: CostStack }>(
      `/api/admin/profit-engine/cost-stack?productId=${encodeURIComponent(productId)}&${scenarioParams}`,
    ),
    enabled: !!productId,
  });

  const scenarioObj = useMemo(() => ({
    channel,
    fulfillmentMethod: fulfillment,
    cycleIndex: cycleIndex ? parseInt(cycleIndex, 10) : null,
    shippingZone: shippingZone || undefined,
    paymentMethod: pspProvider ? { provider: pspProvider, scheme: pspScheme, currency: "NOK" } : undefined,
  }), [channel, fulfillment, cycleIndex, shippingZone, pspProvider, pspScheme]);

  const suggestQ = useQuery({
    queryKey: ["pe-price-suggest", productId, scenarioParams, targetMarginPct],
    queryFn: () => postJson<{ recommendedPriceOre: number; costStack: CostStack; warnings: RuleEval[] }>(
      "/api/admin/profit-engine/price-suggest",
      { productId, scenario: scenarioObj, targetMarginPct: Number(targetMarginPct) },
    ),
    enabled: !!productId && targetMarginPct !== "",
  });

  const overrideOre = overridePriceKr ? Math.round(Number(overridePriceKr) * 100) : null;
  const marginAtPriceQ = useQuery({
    queryKey: ["pe-margin-at-price", productId, scenarioParams, overrideOre],
    queryFn: () => postJson<{ marginOre: number; marginPct: number; costStack: CostStack; warnings: RuleEval[] }>(
      "/api/admin/profit-engine/margin-at-price",
      { productId, scenario: scenarioObj, priceOre: overrideOre },
    ),
    enabled: !!productId && overrideOre !== null && overrideOre >= 0,
  });

  const subPreviewQ = useQuery({
    queryKey: ["pe-sub-preview", productId, scenarioParams],
    queryFn: () => getJson<{ cycles: CycleRow[] }>(
      `/api/admin/profit-engine/subscription-preview?productId=${encodeURIComponent(productId)}&cycles=12&${scenarioParams}`,
    ),
    enabled: !!productId && channel === "subscription",
  });

  const cellStyle: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid #2a2a2a" };
  const inputStyle: React.CSSProperties = {
    background: "#111", color: "#eee", border: "1px solid #444", padding: "6px 8px", borderRadius: 4, width: "100%",
  };

  return (
    <div className="admin-nerve-scope" style={{ padding: 24 }} data-testid="page-pris-kalkulator">
      <h1 style={{ fontSize: 24, marginBottom: 4 }}>Pris-kalkulator</h1>
      <p style={{ color: "#aaa", marginBottom: 20 }}>
        Beregn lønnsomhet på tvers av kanaler, fulfillment-metoder og abo-sykluser.
        Bruk vedlikeholds-skjermene for å pleie kost-komponenter, frakt-rate-cards, PSP-gebyrer og prising-regler.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 20 }}>
        <label style={{ fontSize: 12 }}>
          Produkt
          <select
            data-testid="select-product"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            style={inputStyle}
          >
            <option value="">— velg —</option>
            {productsQ.data?.products?.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label style={{ fontSize: 12 }}>
          Kanal
          <select data-testid="select-channel" value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)} style={inputStyle}>
            {CHANNELS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12 }}>
          Fulfillment
          <select data-testid="select-fulfillment" value={fulfillment} onChange={(e) => setFulfillment(e.target.value as typeof fulfillment)} style={inputStyle}>
            {FULFILLMENTS.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12 }}>
          Sykel-indeks (abo)
          <input data-testid="input-cycle" value={cycleIndex} onChange={(e) => setCycleIndex(e.target.value)} placeholder="1, 2, …" style={inputStyle} />
        </label>
        <label style={{ fontSize: 12 }}>
          Frakt-sone
          <input data-testid="input-zone" value={shippingZone} onChange={(e) => setShippingZone(e.target.value)} placeholder="NO, EU, …" style={inputStyle} />
        </label>
        <label style={{ fontSize: 12 }}>
          PSP
          <input data-testid="input-psp-provider" value={pspProvider} onChange={(e) => setPspProvider(e.target.value)} placeholder="stripe, vipps, klarna" style={inputStyle} />
        </label>
        <label style={{ fontSize: 12 }}>
          PSP-scheme
          <input data-testid="input-psp-scheme" value={pspScheme} onChange={(e) => setPspScheme(e.target.value)} placeholder="card, vipps, paylater" style={inputStyle} />
        </label>
      </div>

      {productId && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
          <section>
            <h2 style={{ fontSize: 16, color: "#d4af37", marginBottom: 8 }}>Kost-stack</h2>
            {stackQ.isLoading && <p>Laster…</p>}
            {stackQ.data && (
              <div data-testid="table-cost-stack" style={{ background: "#0e0e0e", border: "1px solid #2a2a2a" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr 1fr", padding: "8px 12px", color: "#888", fontSize: 12, borderBottom: "1px solid #2a2a2a" }}>
                  <span>Komponent</span><span>Beløp</span><span>Kilde</span>
                </div>
                {stackQ.data.costStack.lines.map((l, i) => (
                  <div key={i} style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr 1fr", ...cellStyle }} data-testid={`row-cost-line-${i}`}>
                    <span>
                      {l.componentType}
                      {l.fromFallback && <span style={{ color: "#eab308", marginLeft: 6, fontSize: 11 }}>(fallback)</span>}
                      {l.detail && <div style={{ fontSize: 10, color: "#777" }}>{l.detail}</div>}
                    </span>
                    <span data-testid={`text-amount-${l.componentType}`}>{formatKr(l.amountOre)}</span>
                    <span style={{ color: "#888", fontSize: 11 }}>{l.source}</span>
                  </div>
                ))}
                <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr 1fr", padding: "12px", background: "#161616", fontWeight: 600 }}>
                  <span>Total kost</span>
                  <span data-testid="text-total-cost">{formatKr(stackQ.data.costStack.totalCostOre)}</span>
                  <span></span>
                </div>
                {stackQ.data.costStack.fellBackToProductEconomics && (
                  <div style={{ padding: 10, color: "#eab308", fontSize: 12 }}>
                    En eller flere komponenter brukte fallback fra `product_economics` eller `products.cost_price_ore`.
                  </div>
                )}
              </div>
            )}
          </section>

          <section>
            <h2 style={{ fontSize: 16, color: "#d4af37", marginBottom: 8 }}>Pris-forslag</h2>
            <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a", padding: 12, marginBottom: 16 }}>
              <label style={{ fontSize: 12 }}>
                Mål-margin (%)
                <input data-testid="input-target-margin" value={targetMarginPct} onChange={(e) => setTargetMarginPct(e.target.value)} style={inputStyle} />
              </label>
              {suggestQ.data && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12, color: "#888" }}>Anbefalt utsalgspris</div>
                  <div data-testid="text-recommended-price" style={{ fontSize: 24, color: "#d4af37" }}>
                    {formatKr(suggestQ.data.recommendedPriceOre)}
                  </div>
                  {suggestQ.data.warnings?.filter((w) => w.violated).map((w) => (
                    <div key={w.rule.id} style={{ color: "#a01a3a", fontSize: 12, marginTop: 6 }} data-testid={`text-warning-${w.rule.id}`}>
                      Regel-brudd ({w.rule.severity}): {w.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a", padding: 12 }}>
              <label style={{ fontSize: 12 }}>
                Sjekk margin ved pris (kr)
                <input data-testid="input-override-price" value={overridePriceKr} onChange={(e) => setOverridePriceKr(e.target.value)} placeholder="f.eks. 499" style={inputStyle} />
              </label>
              {marginAtPriceQ.data && (
                <div style={{ marginTop: 12, display: "flex", gap: 24 }}>
                  <div>
                    <div style={{ fontSize: 12, color: "#888" }}>Margin</div>
                    <div data-testid="text-margin-ore" style={{ fontSize: 18 }}>{formatKr(marginAtPriceQ.data.marginOre)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 12, color: "#888" }}>Margin %</div>
                    <div data-testid="text-margin-pct" style={{ fontSize: 18 }}>{marginAtPriceQ.data.marginPct.toFixed(1)} %</div>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {productId && (
        <LtvPanel productId={productId} scenarioObj={scenarioObj} />
      )}

      {productId && channel === "subscription" && (
        <section style={{ marginTop: 24 }}>
          <h2 style={{ fontSize: 16, color: "#d4af37", marginBottom: 8 }}>Abo-livssyklus (12 sykler)</h2>
          {subPreviewQ.data && (
            <div style={{ background: "#0e0e0e", border: "1px solid #2a2a2a", overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ color: "#888", fontSize: 12 }}>
                    <th style={cellStyle}>Sykel</th>
                    <th style={cellStyle}>Total kost</th>
                    <th style={cellStyle}>Utsalgspris</th>
                    <th style={cellStyle}>Margin (kr)</th>
                  </tr>
                </thead>
                <tbody>
                  {subPreviewQ.data.cycles.map((c) => (
                    <tr key={c.cycleIndex} data-testid={`row-cycle-${c.cycleIndex}`}>
                      <td style={cellStyle}>{c.cycleIndex}</td>
                      <td style={cellStyle}>{formatKr(c.costStack.totalCostOre)}</td>
                      <td style={cellStyle}>{formatKr(c.suggestedPriceOre)}</td>
                      <td style={{ ...cellStyle, color: c.marginOre < 0 ? "#a01a3a" : "#d4af37" }}>{formatKr(c.marginOre)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
