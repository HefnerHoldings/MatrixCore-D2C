import { ACCENTS, AiInsightRow, Bars, Card, KpiCard, LineChart, NavSection, NerveShell, StatusPill } from "./_shell";

const accent = ACCENTS.emerald;

const nav: NavSection[] = [
  {
    label: "OVERSIKT",
    items: [
      { id: "hub", label: "Koblinger-hub", icon: <span>⌂</span>, dot: true },
      { id: "logg", label: "Sync-logg", icon: <span>≡</span>, badge: 1248, active: true },
    ],
  },
  {
    label: "KILDER",
    items: [
      { id: "kilder", label: "Alle kilder", icon: <span>⊕</span>, badge: 8 },
      { id: "webhooks", label: "Webhooks", icon: <span>◇</span>, badge: 12 },
      { id: "api", label: "API-nøkler", icon: <span>◈</span> },
    ],
  },
];

const sourceMeta: Record<string, { label: string; mark: string; color: string }> = {
  shopify: { label: "Shopify", mark: "S", color: "#95BF47" },
  woo: { label: "WooCommerce", mark: "W", color: "#7B57AB" },
  klaviyo: { label: "Klaviyo", mark: "K", color: "#FF6900" },
  meta: { label: "Meta Ads", mark: "M", color: "#0668E1" },
  klarna: { label: "Klarna", mark: "K", color: "#FFB3C7" },
};

type EventStatus = "ok" | "warn" | "crit";

const events: {
  tid: string;
  kilde: keyof typeof sourceMeta;
  type: string;
  preview: string;
  status: EventStatus;
  latency: string;
}[] = [
  { tid: "for 2 sek", kilde: "shopify", type: "order.created", preview: "#4892 — kr 1 240 — Anna B.", status: "ok", latency: "142 ms" },
  { tid: "for 8 sek", kilde: "klaviyo", type: "profile.updated", preview: "marius@olsen.no — VIP-segment", status: "ok", latency: "98 ms" },
  { tid: "for 14 sek", kilde: "meta", type: "ad.performance", preview: "Sommer 2026 — ROAS 5,8x", status: "ok", latency: "212 ms" },
  { tid: "for 22 sek", kilde: "shopify", type: "fulfillment.created", preview: "#4891 — sendt fra Oslo", status: "ok", latency: "168 ms" },
  { tid: "for 38 sek", kilde: "woo", type: "order.updated", preview: "#WC-2104 — status: betalt", status: "ok", latency: "284 ms" },
  { tid: "for 52 sek", kilde: "klarna", type: "payment.captured", preview: "#4890 — kr 690 — Ingrid H.", status: "ok", latency: "176 ms" },
  { tid: "for 1 min", kilde: "shopify", type: "inventory.low", preview: "SPF50 Mineral — 12 igjen", status: "warn", latency: "204 ms" },
  { tid: "for 1 min", kilde: "meta", type: "ad.spend.update", preview: "kr 1 240 brukt på Bronze Glow", status: "ok", latency: "188 ms" },
  { tid: "for 2 min", kilde: "klaviyo", type: "flow.triggered", preview: "Velkomst-serie — Solveig E.", status: "ok", latency: "112 ms" },
  { tid: "for 2 min", kilde: "shopify", type: "webhook.timeout", preview: "fulfillment.update — retry 1/3", status: "crit", latency: "5 200 ms" },
  { tid: "for 3 min", kilde: "woo", type: "customer.created", preview: "henrik@vatn.no — Kristiansand", status: "ok", latency: "214 ms" },
  { tid: "for 3 min", kilde: "shopify", type: "order.created", preview: "#4889 — kr 489 — Lars P.", status: "ok", latency: "138 ms" },
];

const eventsPerMin: number[] = [
  18, 22, 19, 24, 26, 21, 28, 24, 32, 30, 28, 26,
  31, 35, 38, 34, 30, 28, 32, 36, 40, 42, 38, 36,
  34, 32, 38, 44, 48, 52, 46, 44, 42, 48, 54, 58,
  56, 52, 48, 46, 50, 54, 58, 62, 58, 54, 52, 56,
  60, 64, 62, 58, 54, 50, 48, 52, 56, 54, 50, 48,
];

const errorBreakdown = [12, 8, 4, 6, 2];
const errorLabels = ["Shopify", "Woo", "Klaviyo", "Meta", "Klarna"];

function SourceBadge({ kilde }: { kilde: keyof typeof sourceMeta }) {
  const meta = sourceMeta[kilde];
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="w-5 h-5 rounded grid place-items-center text-[10px] font-bold text-white shrink-0"
        style={{ background: meta.color }}
        aria-hidden="true"
      >
        {meta.mark}
      </span>
      <span className="text-[12px] text-slate-700">{meta.label}</span>
    </span>
  );
}

type FilterDropdownProps = {
  label: string;
  value: string;
  testid: string;
};

function FilterDropdown({ label, value, testid }: FilterDropdownProps) {
  return (
    <label className="flex items-center gap-2 text-[11px]" data-testid={testid}>
      <span className="text-slate-500 font-mono uppercase tracking-wider">{label}</span>
      <span className="inline-flex items-center gap-2 px-2.5 py-1.5 border border-slate-300 rounded bg-white text-[12px] text-slate-700 cursor-pointer hover:border-slate-400">
        {value}
        <span className="text-slate-400">▾</span>
      </span>
    </label>
  );
}

export function SyncLoggPanel({ embedded = false }: { embedded?: boolean } = {}) {
  return (
    <>
      {embedded ? (
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[22px] font-semibold text-slate-900">Sync-logg</div>
            <div className="text-sm text-slate-500 mt-0.5">
              Lever-tid og status for hvert event som flyter mellom Royal Tan og koblede plattformer.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export-log">↧ Eksporter logg</button>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-replay-failed">↻ Spill av feilede</button>
          </div>
        </div>
      ) : (
        <div>
          <div className="text-[22px] font-semibold text-slate-900">Sync-logg</div>
          <div className="text-sm text-slate-500 mt-0.5">
            Lever-tid og status for hvert event som flyter mellom Royal Tan og koblede plattformer.
          </div>
        </div>
      )}

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="EVENTS SISTE TIME"
          value="1 248"
          sub="snitt 1 084 / time"
          delta="+15% vs snitt"
          deltaTone="up"
          icon="≡"
        />
        <KpiCard
          accent={accent}
          label="EVENTS SISTE 24T"
          value="28 412"
          sub="alle kilder samlet"
          delta="+8% vs i går"
          deltaTone="up"
          icon="≡"
        />
        <KpiCard
          accent={accent}
          label="FEILEDE"
          value="12"
          sub="0,04% av total"
          delta="−4 vs i går"
          deltaTone="up"
          icon="!"
        />
        <KpiCard
          accent={accent}
          label="GJ.SNITT LATENCY"
          value="184 ms"
          sub="måltall: 250 ms"
          delta="−12 ms denne uka"
          deltaTone="up"
          icon="↻"
        />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "LATENS-TOPP", text: "Meta Ads har P95-latens 612 ms siste 30 min — over måltallet på 250 ms", sub: "Mistenker rate-limiting fra Meta. Vurder å redusere polling-intervall til 5 min." },
          { tone: "kritisk", label: "WEBHOOK BACKOFF", text: "Klaviyo profile.updated har feilet 4 ganger — backoff 60s aktiv", sub: "Endepunkt-signatur feiler — sjekk at API-nøkkel ikke er rotert uten oppdatering her." },
        ]}
      />

      <Card
        title="Hendelser — sanntid"
        subtitle="Oppdateres hvert sekund · 12 nyeste vises"
        action={
          <span className={`text-[11px] ${accent.text} font-mono tracking-wider flex items-center gap-1.5`}>
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: accent.hex, boxShadow: `0 0 6px ${accent.hex}` }}
            />
            STREAMER
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-3 pb-4 mb-4 border-b border-slate-100">
          <FilterDropdown label="Kilde" value="Alle (5)" testid="filter-kilde" />
          <FilterDropdown label="Event-type" value="Alle" testid="filter-type" />
          <FilterDropdown label="Status" value="Alle" testid="filter-status" />
          <FilterDropdown label="Tidsrom" value="Siste time" testid="filter-tid" />
          <button
            className="ml-auto text-[11px] text-slate-500 hover:text-slate-700 font-mono tracking-wider"
            data-testid="btn-clear-filters"
          >
            ⟲ NULLSTILL
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">Tid</th>
                <th className="text-left py-2 font-medium">Kilde</th>
                <th className="text-left py-2 font-medium">Event</th>
                <th className="text-left py-2 font-medium">Detaljer</th>
                <th className="text-left py-2 font-medium">Status</th>
                <th className="text-right py-2 font-medium">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {events.map((e, i) => (
                <tr
                  key={i}
                  className="hover:bg-slate-50 transition"
                  data-testid={`row-event-${i}`}
                >
                  <td className="py-2.5 text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
                    {e.tid}
                  </td>
                  <td className="py-2.5">
                    <SourceBadge kilde={e.kilde} />
                  </td>
                  <td className="py-2.5 font-mono text-[12px] text-slate-700">{e.type}</td>
                  <td className="py-2.5 text-[12px] text-slate-600">{e.preview}</td>
                  <td className="py-2.5">
                    <StatusPill tone={e.status === "ok" ? "ok" : e.status === "warn" ? "warn" : "crit"}>
                      {e.status === "ok" ? "● levert" : e.status === "warn" ? "▲ advarsel" : "! feilet"}
                    </StatusPill>
                  </td>
                  <td
                    className={`py-2.5 text-right font-mono text-[12px] tabular-nums ${
                      e.status === "crit" ? "text-rose-600 font-semibold" : "text-slate-600"
                    }`}
                  >
                    {e.latency}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card
          className="col-span-8"
          title="Events per minutt — siste time"
          subtitle="60 datapunkter · alle kilder samlet"
          action={
            <div className="flex gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full" style={{ background: accent.hex }} />
                Events / min
              </span>
            </div>
          }
        >
          <LineChart series={eventsPerMin} color={accent.hex} height={200} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>
              Toppen: <span className="font-semibold text-slate-800">64 events / min</span> kl. 19:18
            </div>
            <div>
              Snitt: <span className="font-semibold text-slate-800">42 events / min</span>
            </div>
          </div>
        </Card>

        <Card
          className="col-span-4"
          title="Feilfordeling siste 24 t"
          subtitle="32 totale feilede events · per kilde"
        >
          <Bars data={errorBreakdown} color={accent.hex} labels={errorLabels} height={140} highlight={0} />
          <ul className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100 space-y-1.5">
            {errorBreakdown.map((v, i) => (
              <li
                key={errorLabels[i]}
                className="flex items-center justify-between"
                data-testid={`row-error-${errorLabels[i].toLowerCase()}`}
              >
                <span className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ background: i === 0 ? "#F59E0B" : accent.hex }}
                  />
                  {errorLabels[i]}
                </span>
                <span className="tabular-nums font-semibold text-slate-700">{v}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

export default function SyncLogg() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Sync-logg"]}
      pageTitle="Sync-logg"
      pageSubtitle="Sanntids-events fra alle tilkoblede kilder"
      nav={nav}
      accent={accent}
    >
      <SyncLoggPanel />
    </NerveShell>
  );
}
