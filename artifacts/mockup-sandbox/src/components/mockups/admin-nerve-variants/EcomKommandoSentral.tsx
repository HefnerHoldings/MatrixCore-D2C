import { NerveShell, KpiCard, AiInsightRow, Card, LineChart, Bars, Donut, StatusPill, Sparkline, ACCENTS } from "./_shell";

const accent = ACCENTS.blue;

const nav = [
  {
    label: "OVERSIKT",
    items: [
      { id: "puls", label: "Butikk-puls", icon: <span>◧</span>, active: true, dot: true },
      { id: "rapport", label: "Rapporter", icon: <span>≡</span> },
      { id: "ai", label: "AI-senter", icon: <span>◎</span> },
    ],
  },
  {
    label: "HANDEL",
    items: [
      { id: "ordrer", label: "Ordre", icon: <span>▤</span>, badge: 24 },
      { id: "produkt", label: "Produkter", icon: <span>▣</span> },
      { id: "lager", label: "Lager", icon: <span>▦</span>, badge: "!" },
      { id: "frakt", label: "Frakt & retur", icon: <span>↗</span> },
    ],
  },
  {
    label: "KUNDE",
    items: [
      { id: "kunder", label: "Kunder", icon: <span>◉</span> },
      { id: "vurdering", label: "Vurderinger", icon: <span>★</span> },
      { id: "kupong", label: "Kuponger", icon: <span>%</span> },
    ],
  },
  {
    label: "ØKONOMI",
    items: [
      { id: "salg", label: "Salgsrapport", icon: <span>$</span> },
      { id: "regnskap", label: "Regnskap", icon: <span>∑</span> },
      { id: "mva", label: "MVA", icon: <span>%</span> },
    ],
  },
  {
    label: "SYSTEM",
    items: [
      { id: "innstilling", label: "Innstillinger", icon: <span>⚙</span> },
    ],
  },
];

const omsetning = [120, 132, 128, 141, 138, 152, 159, 168, 162, 178, 185, 192];
const ordreBars = [42, 58, 64, 71, 88, 96, 38];
const dager = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];
const mnd = ["Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des"];

export default function EcomKommandoSentral() {
  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Butikk-puls", "Hovedoversikt"]}
      pageTitle="Butikk-puls"
      pageSubtitle="Hovedoversikt — sanntid"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-export">≡ Generer rapport</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ai">◎ Kjør AI-analyse</button>
        </>
      }
    >
      {/* Greeting */}
      <div>
        <div className="text-[22px] font-semibold text-slate-900">God morgen, Silje 👋</div>
        <div className="text-sm text-slate-500 mt-0.5">Her er dagens butikkstatus for Royal Tan AS.</div>
      </div>

      {/* Top KPI strip */}
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="OMSETNING I DAG" value="485k" sub="NOK" delta="+5.2% vs i går" deltaTone="up" icon="$" />
        <KpiCard accent={accent} label="ORDRE I DAG" value="324" sub="snitt 18/t" delta="+12% vs snitt" deltaTone="up" icon="▤" />
        <KpiCard accent={accent} label="KONVERTERING" value="3.4%" sub="Mål: 3.0%" delta="+0.4pp denne uka" deltaTone="up" icon="◎" />
        <KpiCard accent={accent} label="AKTIVE HANDLEVOGNER" value="148" sub="29 forlatte siste time" delta="-8 vs snitt" deltaTone="down" icon="🛒" />
      </div>

      {/* AI insights */}
      <AiInsightRow
        items={[
          { tone: "kritisk", label: "KRITISK", text: "Solkrem SPF50 går tom på 36 timer", sub: "Anbefaler hastebestilling 200 enheter fra Anwar Distribution." },
          { tone: "mulighet", label: "MULIGHET", text: "Pakke «After-sun + balm» øker snitt-handlevogn 18%", sub: "Foreslår å løfte den til hovedbanner på forsiden." },
          { tone: "advarsel", label: "ADVARSEL", text: "Frakt-feil hos PostNord — 3 ordre fast", sub: "Sjekk leveringssporing før kl. 14 for kundekontakt." },
        ]}
      />

      {/* Main charts row */}
      <div className="grid grid-cols-3 gap-4">
        <Card title="Omsetning" subtitle="Siste 12 mnd vs. forrige år (NOK 1000)" className="col-span-2"
          action={<div className="flex gap-3 text-[11px] text-slate-500"><span className="flex items-center gap-1"><span className="w-2 h-2 bg-blue-600 rounded-full" />I år</span><span className="flex items-center gap-1"><span className="w-2 h-2 bg-slate-300 rounded-full" />I fjor</span></div>}
        >
          <LineChart series={omsetning} color={accent.hex} labels={mnd} />
        </Card>
        <Card title="Ordre — denne uka" subtitle="Daglig volum">
          <Bars data={ordreBars} color={accent.hex} labels={dager} highlight={4} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Total uke: <span className="font-semibold text-slate-800">457</span></div>
            <div className="text-emerald-600">+11% vs forrige</div>
          </div>
        </Card>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-3 gap-4">
        <Card title="Topp-produkter i dag" subtitle="Etter omsetning" className="col-span-2">
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Produkt</th>
                <th className="text-left">Kategori</th>
                <th className="text-right">Solgt</th>
                <th className="text-right">Omsetning</th>
                <th className="text-right">Trend</th>
                <th className="text-right">Lager</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {[
                { p: "Bronze Glow Self-Tan 200ml", k: "Selvbruning", solgt: 84, oms: "84 000", t: [12,14,18,22,28,32,36], lager: "ok" },
                { p: "Silk Mist Spray Tan", k: "Spray", solgt: 62, oms: "62 000", t: [22,18,16,14,12,10,8], lager: "warn" },
                { p: "After-sun Bundle", k: "Bundle", solgt: 41, oms: "53 300", t: [8,10,12,18,22,28,30], lager: "ok" },
                { p: "Tan Eraser Mitt", k: "Tilbehør", solgt: 38, oms: "21 850", t: [14,12,18,16,20,22,24], lager: "ok" },
                { p: "Solkrem SPF50 Glow", k: "Sol", solgt: 29, oms: "17 400", t: [18,22,26,30,28,24,12], lager: "crit" },
              ].map((r, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0">
                  <td className="py-2.5 font-medium text-slate-800">{r.p}</td>
                  <td className="text-slate-500 text-xs">{r.k}</td>
                  <td className="text-right">{r.solgt}</td>
                  <td className="text-right font-semibold">{r.oms}</td>
                  <td className="text-right"><div className="inline-block"><Sparkline data={r.t} color={accent.hex} /></div></td>
                  <td className="text-right">
                    <StatusPill tone={r.lager as any}>{r.lager === "ok" ? "OK" : r.lager === "warn" ? "Lav" : "Kritisk"}</StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div className="space-y-4">
          <Card title="Konvertering" subtitle="Mål: 3.0%">
            <div className="flex justify-center"><Donut value={68} label="3.4%" sub="DENNE UKA" color={accent.hex} /></div>
            <div className="text-[11px] text-slate-500 text-center mt-2">68% over mål — beste uke i Q2</div>
          </Card>
          <Card title="Live-aktivitet" subtitle="Siste 5 minutter">
            <ul className="space-y-2 text-[12px]">
              {[
                { t: "19:38", a: "Ordre #4127", d: "Ingrid H. — Oslo, 1 240 kr", tone: accent.text },
                { t: "19:36", a: "Ny kunde", d: "Maja S. registrerte konto", tone: "text-emerald-600" },
                { t: "19:34", a: "Ordre #4126", d: "Petter L. — Bergen, 685 kr", tone: accent.text },
                { t: "19:32", a: "Vurdering", d: "5★ på Bronze Glow", tone: "text-amber-600" },
                { t: "19:30", a: "Forlatt vogn", d: "Eskild K. — 2 produkter", tone: "text-slate-500" },
              ].map((e, i) => (
                <li key={i} className="flex gap-2 items-start">
                  <span className="text-[10px] tabular-nums text-slate-400 pt-0.5">{e.t}</span>
                  <div className="flex-1">
                    <div className={`font-medium ${e.tone}`}>{e.a}</div>
                    <div className="text-slate-500">{e.d}</div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {/* Channel split bottom */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { kanal: "Nettbutikk direkte", pct: 58, oms: "281 300", flag: "🌐", tone: "ok" },
          { kanal: "Google Shopping", pct: 24, oms: "116 400", flag: "🛍", tone: "ok" },
          { kanal: "Instagram Shop", pct: 12, oms: "58 200", flag: "📷", tone: "warn" },
          { kanal: "Klarna affiliate", pct: 6, oms: "29 100", flag: "🅺", tone: "ok" },
        ].map((c, i) => (
          <div key={i} className="bg-white rounded-lg border border-slate-200 p-4">
            <div className="flex items-center justify-between">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase">{c.kanal}</div>
              <div className="text-lg">{c.flag}</div>
            </div>
            <div className="text-2xl font-semibold mt-2">{c.pct}%</div>
            <div className="text-[11px] text-slate-500">{c.oms} kr i dag</div>
            <div className="mt-3 h-1.5 bg-slate-100 rounded">
              <div className={`h-1.5 ${accent.bg} rounded`} style={{ width: `${c.pct}%` }} />
            </div>
          </div>
        ))}
      </div>
    </NerveShell>
  );
}
