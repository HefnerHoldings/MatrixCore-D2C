import { NerveShell, NavSection, Card, StatusPill, ACCENTS } from "./_shell";

const accent = ACCENTS.emerald;

const nav: NavSection[] = [
  { label: "OVERSIKT", items: [
    { id: "hub",    label: "Koblinger-hub", icon: <span>⌂</span>, dot: true },
    { id: "kilder", label: "Kilder",        icon: <span>≡</span>, badge: 8 },
    { id: "logg",   label: "Sync-logg",     icon: <span>↻</span>, active: true },
  ]},
  { label: "INTEGRASJONER", items: [
    { id: "shop",  label: "Shopify",   icon: <span>S</span>, badge: "!" },
    { id: "klar",  label: "Klarna",    icon: <span>K</span> },
    { id: "vipp",  label: "Vipps",     icon: <span>V</span> },
    { id: "mail",  label: "Mailchimp", icon: <span>M</span>, badge: "!" },
    { id: "ga4",   label: "GA4",       icon: <span>G</span>, badge: "!" },
    { id: "meta",  label: "Meta CAPI", icon: <span>M</span> },
    { id: "post",  label: "Posten",    icon: <span>P</span> },
    { id: "gsc",   label: "GSC",       icon: <span>G</span> },
  ]},
  { label: "VARSLER", items: [
    { id: "varsler", label: "Varselsenter", icon: <span>!</span>, badge: 3 },
    { id: "webhook", label: "Webhooks",     icon: <span>⊕</span> },
  ]},
];

type SyncStatus = "ok" | "warn" | "crit";
type SyncRad = {
  kilde: string;
  tid: string;
  status: SyncStatus;
  varighet: string;
  rader: string;
  notat?: string;
};

const rader: SyncRad[] = [
  { kilde: "Shopify katalog",    tid: "12:14", status: "ok",   varighet: "4.2s",  rader: "1 248" },
  { kilde: "Klarna ordre",       tid: "12:32", status: "ok",   varighet: "2.8s",  rader: "87" },
  { kilde: "Vipps refusjoner",   tid: "12:45", status: "ok",   varighet: "1.2s",  rader: "12" },
  { kilde: "Mailchimp segmenter",tid: "11:50", status: "warn", varighet: "8.4s",  rader: "412 / 820", notat: "delvis" },
  { kilde: "Posten sporing",     tid: "10:22", status: "ok",   varighet: "3.6s",  rader: "234" },
  { kilde: "GA4 events",         tid: "09:40", status: "crit", varighet: "30.0s", rader: "0", notat: "timeout" },
  { kilde: "Meta CAPI",          tid: "09:38", status: "ok",   varighet: "2.1s",  rader: "1 482" },
  { kilde: "GSC posisjoner",     tid: "08:00", status: "ok",   varighet: "12.4s", rader: "8 240" },
];

const statusPill: Record<SyncStatus, { tone: "ok" | "warn" | "crit"; label: string; icon: string }> = {
  ok:   { tone: "ok",   label: "Vellykket", icon: "✓" },
  warn: { tone: "warn", label: "Advarsel",  icon: "!" },
  crit: { tone: "crit", label: "Feil",      icon: "!" },
};

const filterChips: { label: string; count: number; active?: boolean }[] = [
  { label: "Alle",      count: 8, active: true },
  { label: "Vellykket", count: 6 },
  { label: "Advarsel",  count: 1 },
  { label: "Feil",      count: 1 },
];

export default function SyncLoggStaleData() {
  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Sync-logg"]}
      pageTitle="Sync-logg"
      pageSubtitle="Siste sync 2t 14m siden — varsel sendt"
      nav={nav}
      accent={accent}
    >
      <div className="bg-amber-50 border border-amber-200 rounded-lg p-5" data-testid="banner-stale-data">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded bg-amber-500 text-white grid place-items-center text-xl font-bold shrink-0">!</div>
          <div className="flex-1">
            <div className="text-sm font-semibold text-amber-900">Data er foreldet</div>
            <div className="text-[12px] text-amber-800 mt-1 leading-relaxed">
              Siste sync av Shopify var 2t 14m siden. Forventet maks intervall: 15 min. Trykk Tving sync nå for å hente nyeste data.
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <button className="text-sm bg-amber-600 text-white rounded-md px-3 py-1.5 hover:bg-amber-700" data-testid="btn-tving-sync">Tving sync nå ↻</button>
            <button className="text-sm border border-amber-300 text-amber-800 rounded-md px-3 py-1.5 hover:bg-amber-100" data-testid="btn-vis-varselshistorikk">Vis varselshistorikk</button>
          </div>
        </div>
      </div>

      <Card
        title="Sync-historikk"
        subtitle="Siste 24 timer — sortert etter nyeste først"
        action={
          <div className="flex gap-1.5">
            {filterChips.map((c, i) => (
              <button
                key={i}
                className={`text-[11px] px-2.5 py-1 rounded-full border ${c.active ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-sync-filter-${c.label.toLowerCase()}`}
              >
                {c.label} ({c.count})
              </button>
            ))}
          </div>
        }
      >
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Kilde</th>
              <th className="text-left">Tidspunkt</th>
              <th className="text-left">Status</th>
              <th className="text-right">Varighet</th>
              <th className="text-right">Rader</th>
              <th className="text-right">Handling</th>
            </tr>
          </thead>
          <tbody>
            {rader.map((r, i) => {
              const cfg = statusPill[r.status];
              return (
                <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-sync-${i}`}>
                  <td className="py-2.5 font-medium text-slate-800">{r.kilde}</td>
                  <td className="text-slate-600 tabular-nums text-[12px]">{r.tid}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <StatusPill tone={cfg.tone}>{cfg.icon} {cfg.label}</StatusPill>
                      {r.notat && <span className="text-[11px] text-slate-500">{r.notat}</span>}
                    </div>
                  </td>
                  <td className="text-right tabular-nums text-slate-600 text-[12px]">{r.varighet}</td>
                  <td className="text-right tabular-nums text-slate-700 text-[12px]">{r.rader}</td>
                  <td className="text-right">
                    <button className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-sync-detalj-${i}`}>Detaljer →</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </NerveShell>
  );
}
