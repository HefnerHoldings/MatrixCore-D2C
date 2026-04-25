import { ACCENTS, AiInsightRow, Card, NavSection, NerveShell, StatusPill } from "./_shell";

const accent = ACCENTS.emerald;

const nav: NavSection[] = [
  {
    label: "OVERSIKT",
    items: [
      { id: "hub", label: "Koblinger-hub", icon: <span>⌂</span>, dot: true },
      { id: "logg", label: "Sync-logg", icon: <span>≡</span>, badge: 1248 },
    ],
  },
  {
    label: "KILDER",
    items: [
      { id: "kilder", label: "Alle kilder", icon: <span>⊕</span>, badge: 8, active: true },
      { id: "webhooks", label: "Webhooks", icon: <span>◇</span>, badge: 12 },
      { id: "api", label: "API-nøkler", icon: <span>◈</span> },
    ],
  },
];

const aiInsights = [
  {
    tone: "mulighet" as const,
    label: "OK",
    text: "Tilkoblingen til Shopify er stabil — 99,92 % oppetid siste 30 dager",
    sub: "Ingen feilede webhook-forsøk siste 24 timer. Sync-latency på 184 ms er innenfor måltallet.",
  },
  {
    tone: "advarsel" as const,
    label: "ADVARSEL",
    text: "Webhook for fulfillment-events svarer tregere enn vanlig (4,2 sek)",
    sub: "Påvirker 8 ordre i kø. Vurder å bytte til polling, eller varsle drift.",
  },
];

type DetailRow = { label: string; value: React.ReactNode; mono?: boolean };

const detaljer: DetailRow[] = [
  { label: "Plattform", value: "Shopify" },
  { label: "Domene", value: "royal-tan.no", mono: true },
  { label: "Butikk-ID", value: "rt-prod-2025", mono: true },
  { label: "API-versjon", value: "2026-01", mono: true },
  { label: "Etablert", value: "12. mar 2025" },
  { label: "Eier", value: "Silje Larsen — Daglig leder" },
];

const helsesjekker = [
  { label: "OAuth-token gyldig", status: "ok", note: "fornyes automatisk om 28 dager" },
  { label: "Webhook-mottak", status: "ok", note: "184 events siste time" },
  { label: "Produktkatalog-sync", status: "ok", note: "sist synket for 2 min" },
  { label: "Ordre-stream", status: "warn", note: "fulfillment forsinket 4,2 sek" },
  { label: "Lagerbeholdning", status: "ok", note: "match 100 % på 87 SKUer" },
];

const skopes = [
  "read_orders",
  "write_orders",
  "read_products",
  "write_products",
  "read_customers",
  "read_fulfillments",
  "read_inventory",
  "write_inventory",
];

const mapping = [
  { from: "order.id", to: "orders.external_id", transform: "direkte" },
  { from: "order.total_price", to: "orders.amount_nok", transform: "1:1 (NOK)" },
  { from: "order.created_at", to: "orders.placed_at", transform: "ISO 8601 → UTC" },
  { from: "order.customer.email", to: "customers.email", transform: "lowercase + trim" },
  { from: "order.shipping_address.zip", to: "addresses.postnummer", transform: "padding 4 siffer" },
  { from: "order.line_items[].sku", to: "order_lines.sku", transform: "direkte" },
  { from: "product.id", to: "products.external_id", transform: "direkte" },
  { from: "product.variant.price", to: "products.price_nok", transform: "1:1 (NOK)" },
  { from: "customer.tags", to: "customers.segments", transform: "splitt på komma" },
  { from: "fulfillment.tracking_number", to: "shipments.tracking_no", transform: "direkte" },
];

function HealthDot({ tone }: { tone: "ok" | "warn" | "crit" }) {
  const color = tone === "ok" ? "#10B981" : tone === "warn" ? "#F59E0B" : "#F43F5E";
  return (
    <span
      className="inline-block w-2 h-2 rounded-full shrink-0"
      style={{ background: color, boxShadow: `0 0 6px ${color}` }}
      aria-hidden="true"
    />
  );
}

export default function KildeDetalj() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Kilder", "Shopify"]}
      pageTitle="Shopify — royal-tan.no"
      pageSubtitle="Tilkobling, helsestatus og felt-mapping for hovedbutikken"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button
            className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-test-connection"
          >
            ◎ Test tilkobling
          </button>
          <button
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-resync-now"
          >
            ↻ Re-syncher nå
          </button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Shopify — royal-tan.no</div>
        <div className="text-sm text-slate-500 mt-0.5">
          Hovedbutikk · 87 produkter · 1 432 aktive kunder · alle hubs leser fra denne kilden.
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 border-l-4 border-l-emerald-500 bg-gradient-to-r from-emerald-50 to-white p-6">
        <div className="grid grid-cols-4 gap-6">
          <div data-testid="banner-col-status">
            <div className="flex items-start gap-3">
              <span
                className="w-4 h-4 rounded-full bg-emerald-500 mt-1.5 shrink-0"
                style={{ boxShadow: "0 0 8px #10B981" }}
                aria-hidden="true"
              />
              <div>
                <div className="text-xl font-semibold text-slate-900 leading-tight">Tilkoblet</div>
                <div className="text-[12px] text-slate-500 mt-0.5">Stabil siden 12 dager</div>
                <span className="inline-block mt-2 text-[10px] font-mono tracking-wider px-2 py-0.5 rounded bg-emerald-100 text-emerald-700">PRODUKSJON</span>
              </div>
            </div>
          </div>

          <div data-testid="banner-col-sync">
            <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">Siste sync</div>
            <div className="text-lg font-semibold text-slate-900 mt-1 leading-none">for 2 min</div>
            <div className="text-[12px] text-slate-600 mt-1">produkter + ordre</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Neste om 8 min</div>
            <button
              className="mt-2 text-[11px] font-medium text-emerald-700 border border-emerald-300 rounded px-2.5 py-1 hover:bg-emerald-50"
              data-testid="btn-force-sync"
            >
              ↻ Tving sync nå
            </button>
          </div>

          <div data-testid="banner-col-helse">
            <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Helse</div>
            <ul className="space-y-1 text-[12px] text-slate-700">
              <li><span className="text-slate-500">Latency:</span> <span className="font-mono">142 ms</span> <span className="text-slate-400">(snitt 7d)</span></li>
              <li><span className="text-slate-500">Oppetid:</span> <span className="font-mono">99,92 %</span></li>
              <li><span className="text-slate-500">Feil siste 24t:</span> <span className="font-mono">0</span></li>
            </ul>
          </div>

          <div data-testid="banner-col-versjon">
            <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Versjon</div>
            <ul className="space-y-1 text-[12px] text-slate-700">
              <li>Shopify Plus 2024-04</li>
              <li>API <span className="font-mono">v2024-04</span></li>
              <li>Webhooks: <span className="font-mono">8 aktive</span></li>
              <li>Felt-mapping: <span className="font-mono">47/47</span> <span className="text-emerald-600">✓</span></li>
            </ul>
          </div>
        </div>
      </div>

      <AiInsightRow items={aiInsights} />

      <div className="grid grid-cols-12 gap-4">
        <Card
          className="col-span-8"
          title="Tilkoblings-detaljer"
          subtitle="OAuth-basert · administrert av matrixCORE"
          action={
            <button
              className={`text-[11px] ${accent.text} font-mono tracking-wider`}
              data-testid="btn-edit-connection"
            >
              REDIGER →
            </button>
          }
        >
          <dl className="divide-y divide-slate-100 text-sm">
            {detaljer.map((d) => (
              <div
                key={d.label}
                className="grid grid-cols-3 gap-4 py-2.5 first:pt-0 last:pb-0"
                data-testid={`row-detail-${d.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                <dt className="text-[11px] uppercase tracking-[0.15em] text-slate-500 font-mono pt-0.5">
                  {d.label}
                </dt>
                <dd className={`col-span-2 text-slate-800 ${d.mono ? "font-mono text-[13px]" : ""}`}>
                  {d.value}
                </dd>
              </div>
            ))}

            <div className="grid grid-cols-3 gap-4 py-2.5">
              <dt className="text-[11px] uppercase tracking-[0.15em] text-slate-500 font-mono pt-0.5">
                Webhook-URL
              </dt>
              <dd className="col-span-2 flex items-center gap-2">
                <code className="flex-1 text-[12px] text-slate-700 font-mono bg-slate-50 border border-slate-200 rounded px-2 py-1 truncate">
                  https://api.royaltan.no/hooks/shopify/abc123
                </code>
                <button
                  className="text-[11px] px-2 py-1 border border-slate-300 rounded hover:bg-slate-50 font-mono tracking-wider"
                  data-testid="btn-copy-webhook"
                >
                  ▤ Kopier
                </button>
              </dd>
            </div>

            <div className="grid grid-cols-3 gap-4 py-2.5 last:pb-0">
              <dt className="text-[11px] uppercase tracking-[0.15em] text-slate-500 font-mono pt-0.5">
                Skopes
              </dt>
              <dd className="col-span-2 flex flex-wrap gap-1.5">
                {skopes.map((s) => (
                  <span
                    key={s}
                    className={`text-[11px] font-mono px-2 py-0.5 rounded ${accent.soft} ${accent.text}`}
                    data-testid={`chip-scope-${s}`}
                  >
                    {s}
                  </span>
                ))}
              </dd>
            </div>
          </dl>
        </Card>

        <Card
          className="col-span-4"
          title="Helsestatus"
          subtitle="Sjekker hver 60. sekund"
          action={
            <span className={`text-[11px] ${accent.text} font-mono tracking-wider`}>4 OK · 1 !</span>
          }
        >
          <ul className="space-y-3">
            {helsesjekker.map((h) => (
              <li
                key={h.label}
                className="flex items-start gap-3"
                data-testid={`row-health-${h.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                <HealthDot tone={h.status as "ok" | "warn" | "crit"} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 leading-tight">{h.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{h.note}</div>
                </div>
                <StatusPill tone={h.status === "ok" ? "ok" : "warn"}>
                  {h.status === "ok" ? "OK" : "Treg"}
                </StatusPill>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card
        title="Felt-mapping"
        subtitle="10 av 18 felter — automatisk foreslått av matrixCORE"
        action={
          <button
            className={`text-[11px] ${accent.text} font-mono tracking-wider`}
            data-testid="btn-add-mapping"
          >
            + LEGG TIL MAPPING
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">Shopify-felt</th>
                <th className="text-left py-2 font-medium w-6"></th>
                <th className="text-left py-2 font-medium">Matrix-felt</th>
                <th className="text-left py-2 font-medium">Transform</th>
                <th className="text-right py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mapping.map((m, i) => (
                <tr
                  key={m.from}
                  className="hover:bg-slate-50 transition"
                  data-testid={`row-mapping-${i}`}
                >
                  <td className="py-2.5 font-mono text-[12px] text-slate-700">{m.from}</td>
                  <td className="py-2.5 text-slate-400 text-center">→</td>
                  <td className="py-2.5 font-mono text-[12px] text-slate-700">{m.to}</td>
                  <td className="py-2.5 text-[12px] text-slate-500">{m.transform}</td>
                  <td className="py-2.5 text-right">
                    <button
                      className={`text-[11px] ${accent.text} font-mono tracking-wider`}
                      data-testid={`btn-edit-mapping-${i}`}
                    >
                      ENDRE →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </NerveShell>
  );
}
