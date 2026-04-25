import { NerveShell, AiInsightRow, Card, LineChart, StatusPill, ACCENTS, NavSection } from "./_shell";

const accent = ACCENTS.cyan;

const nav: NavSection[] = [
  { label: "MATRIXCORE", items: [
    { id: "start", label: "Start", icon: <span>⌂</span>, dot: true },
    { id: "sok", label: "Global søk", icon: <span>⌕</span> },
    { id: "varsler", label: "Varsler", icon: <span>◔</span>, badge: 7 },
  ]},
  { label: "HUBS", items: [
    { id: "hub-nett", label: "Nettbutikk", icon: <span>$</span>, badge: "24" },
    { id: "hub-innhold", label: "Innhold & SEO", icon: <span>✎</span>, badge: "3" },
    { id: "hub-marked", label: "Markedsføring", icon: <span>◎</span> },
    { id: "hub-kobl", label: "Koblinger", icon: <span>⊕</span>, badge: "8" },
  ]},
  { label: "VERKTØY", items: [
    { id: "ai", label: "AI-assistent", icon: <span>◇</span> },
    { id: "rapport", label: "Rapport-bygger", icon: <span>≡</span>, active: true },
    { id: "auto", label: "Automatiseringer", icon: <span>↻</span>, badge: "12" },
  ]},
  { label: "ADMIN", items: [
    { id: "team", label: "Team & roller", icon: <span>◉</span> },
    { id: "innst", label: "Innstillinger", icon: <span>⚙</span> },
  ]},
];

type FieldGroup = { label: string; color: string; soft: string; fields: string[] };

const fieldGroups: FieldGroup[] = [
  { label: "ORDRE",     color: "text-blue-700",    soft: "bg-blue-50",    fields: ["ordrenummer", "beløp", "kunde", "status", "kanal", "dato"] },
  { label: "PRODUKT",   color: "text-emerald-700", soft: "bg-emerald-50", fields: ["navn", "SKU", "kategori", "lagerbeholdning", "pris", "kostpris"] },
  { label: "KAMPANJE",  color: "text-pink-700",    soft: "bg-pink-50",    fields: ["navn", "ROAS", "spend", "konverteringer", "CPA", "CTR"] },
  { label: "ARTIKKEL",  color: "text-violet-700",  soft: "bg-violet-50",  fields: ["tittel", "visninger", "CTR", "konvertering", "publisert", "forfatter"] },
];

const lineSeries = [82, 96, 108, 124, 142, 158, 176, 184, 198, 212, 228, 248, 262, 278, 296, 314, 332, 348, 362, 378, 394, 412, 428, 442, 458, 472, 488, 502, 518, 534];
const lineLabels = ["1. mar", "5", "10", "15", "20", "25", "30. mar"];

const tableRows = [
  { kanal: "Meta",      ordre: 412, omsetning: "kr 482 400", aov: "kr 1 171", konv: "4,8 %" },
  { kanal: "Google",    ordre: 318, omsetning: "kr 384 200", aov: "kr 1 208", konv: "3,9 %" },
  { kanal: "Organisk",  ordre: 248, omsetning: "kr 296 800", aov: "kr 1 197", konv: "5,2 %" },
  { kanal: "E-post",    ordre: 184, omsetning: "kr 248 400", aov: "kr 1 350", konv: "12,4 %" },
  { kanal: "Direkte",   ordre: 96,  omsetning: "kr 132 800", aov: "kr 1 383", konv: "—" },
];

const filterChips = ["Periode: Siste 30 d", "Plattform: Alle", "Valuta: NOK", "Eksklusive returnerte"];

const recipientChips = ["silje@royal-tan.no", "marius@royal-tan.no", "+ legg til"];

export default function RapportBygger() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Rapport-bygger"]}
      pageTitle="Rapport-bygger"
      pageSubtitle="Bygg, lagre og planlegg rapporter på tvers av alle hubs"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-save-report">✓ Lagre</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-export-pdf">▤ Eksporter PDF</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Salg per kanal — siste 30 dager</div>
        <div className="text-sm text-slate-500 mt-0.5">Utkast · sist endret av Silje L. for 14 min siden · ikke planlagt for levering ennå</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        {[
          { slug: "salg-mnd",   title: "Salg-månedsrapport", desc: "Inntekt, ROAS, topp-produkter",        used: "Brukt 24x", bar: "bg-cyan-500" },
          { slug: "roas-kanal", title: "ROAS pr kanal",       desc: "Meta vs Google vs TikTok vs E-post",   used: "Brukt 18x", bar: "bg-pink-500" },
          { slug: "innhold",    title: "Innhold-ytelse",      desc: "Topp-artikler, SEO-vekst, AI-bidrag",  used: "Brukt 12x", bar: "bg-violet-500" },
          { slug: "kohort",     title: "Kunde-kohort",        desc: "MRR-bevegelse, churn, LTV",            used: "Brukt 9x",  bar: "bg-blue-500" },
        ].map((m) => (
          <div key={m.slug} className="relative bg-white rounded-lg border border-slate-200 overflow-hidden p-4 pl-5" data-testid={`card-mal-${m.slug}`}>
            <span className={`absolute left-0 top-0 bottom-0 w-1 ${m.bar}`} />
            <div className="text-sm font-semibold text-slate-800">{m.title}</div>
            <div className="text-[12px] text-slate-500 mt-1 leading-snug">{m.desc}</div>
            <div className="flex items-center justify-between mt-3">
              <span className="text-[10px] tracking-wider text-slate-400 uppercase">{m.used}</span>
              <button className={`text-[11px] ${accent.bg} text-white rounded px-2.5 py-1`} data-testid={`btn-bruk-mal-${m.slug}`}>Bruk mal</button>
            </div>
          </div>
        ))}
      </div>

      <Card title="Mine planlagte rapporter" subtitle="5 aktive leveranser" className="col-span-12"
        action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-new-schedule">+ Ny planlagt →</button>}
      >
        <table className="w-full text-sm">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Navn</th>
              <th className="text-left">Tidsplan</th>
              <th className="text-left">Mottakere</th>
              <th className="text-left">Format</th>
              <th className="text-left">Siste sendt</th>
              <th className="text-right">Handling</th>
            </tr>
          </thead>
          <tbody>
            {[
              { name: "Salg-månedsrapport",       schedule: "Månedlig 1. kl 07:00",  recipients: ["AB", "MO", "SE"], extra: 0, format: "PDF",   tone: "info" as const,    last: "1 apr 07:02" },
              { name: "ROAS pr kanal — uke",      schedule: "Hver mandag 08:00",     recipients: ["MO", "HV"],       extra: 2, format: "Excel", tone: "ok" as const,      last: "29 apr 08:00" },
              { name: "Topp-artikler ukentlig",   schedule: "Hver fredag 16:00",     recipients: ["AB", "IH"],       extra: 0, format: "PDF",   tone: "info" as const,    last: "26 apr 16:00" },
              { name: "Lager — lavbeholdning",    schedule: "Daglig 06:30",          recipients: ["LP", "MO"],       extra: 4, format: "CSV",   tone: "neutral" as const, last: "30 apr 06:30" },
              { name: "Kunde-kohort kvartal",     schedule: "Kvartalsvis 1. kl 09",  recipients: ["AB"],             extra: 0, format: "Excel", tone: "ok" as const,      last: "1 apr 09:01" },
            ].map((r, i) => (
              <tr key={r.name} className="border-b border-slate-50 last:border-0" data-testid={`row-schedule-${i}`}>
                <td className="py-3 font-medium text-slate-800">{r.name}</td>
                <td className="text-[12px] text-slate-600">{r.schedule}</td>
                <td>
                  <div className="flex items-center">
                    <div className="flex -space-x-1.5">
                      {r.recipients.map((init, j) => (
                        <span key={j} className="w-6 h-6 rounded-full bg-slate-200 border-2 border-white grid place-items-center text-[9px] font-semibold text-slate-700">{init}</span>
                      ))}
                    </div>
                    {r.extra > 0 && <span className="ml-1.5 text-[11px] text-slate-500">+{r.extra}</span>}
                  </div>
                </td>
                <td><StatusPill tone={r.tone}>{r.format}</StatusPill></td>
                <td className="text-[11px] text-slate-500 font-mono">{r.last}</td>
                <td className="text-right">
                  <button className={`text-[11px] ${accent.text}`} data-testid={`btn-edit-schedule-${i}`}>Rediger →</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET", text: "Du bygger ofte salg-per-kanal — vil du lage en planlagt versjon hver mandag 08:00?", sub: "AI kan sette opp leveransen til 3 mottakere automatisk." },
          { tone: "advarsel", label: "TIPS",     text: "Donut passer bedre når du har færre enn 6 kategorier — du har 5 kanaler nå",        sub: "Bytt visualisering i Innstillinger til høyre." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Felt-bibliotek" subtitle="Dra felt inn i kanvas" className="col-span-3">
          <input
            type="text"
            placeholder="Søk i felt…"
            className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 mb-3 focus:outline-none focus:ring-1 focus:ring-cyan-500"
            data-testid="input-field-search"
          />
          <div className="space-y-4">
            {fieldGroups.map((g) => (
              <div key={g.label}>
                <div className={`text-[10px] tracking-wider ${g.color} uppercase font-semibold mb-1.5`}>{g.label}</div>
                <ul className="space-y-1">
                  {g.fields.map((f, i) => (
                    <li
                      key={f}
                      className="flex items-center gap-2 px-2 py-1.5 text-[12px] text-slate-700 border border-slate-200 rounded hover:bg-slate-50 cursor-grab"
                      data-testid={`field-${g.label.toLowerCase()}-${i}`}
                    >
                      <span className="text-slate-400 text-[10px] font-mono select-none">≡</span>
                      <span className="flex-1">{f}</span>
                      <span className={`text-[9px] tracking-wider px-1 py-0.5 rounded ${g.soft} ${g.color}`}>{g.label.charAt(0)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Rapport-kanvas" subtitle="Salg per kanal — siste 30 dager" className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-clear-canvas">Tøm kanvas →</button>}
        >
          <div className="flex items-center gap-1.5 flex-wrap mb-4">
            {filterChips.map((c, i) => (
              <span
                key={c}
                className={`text-[11px] px-2.5 py-1 rounded-full ${accent.soft} ${accent.text} font-medium`}
                data-testid={`chip-filter-${i}`}
              >
                {c} <button className="ml-1 text-slate-400" data-testid={`btn-remove-chip-${i}`}>!</button>
              </span>
            ))}
            <button className="text-[11px] px-2.5 py-1 rounded-full border border-dashed border-slate-300 text-slate-500 hover:bg-slate-50" data-testid="btn-add-filter">+ Legg til filter</button>
          </div>

          <div className="border border-slate-200 rounded-md p-4 bg-slate-50/40">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Linjegraf · omsetning per dag</div>
            <LineChart series={lineSeries} color={accent.hex} labels={lineLabels} height={200} />
          </div>

          <div className="mt-4">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Datatabell</div>
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Kanal</th>
                  <th className="text-right">Ordre</th>
                  <th className="text-right">Omsetning</th>
                  <th className="text-right">AOV</th>
                  <th className="text-right">Konvertering</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((r, i) => (
                  <tr key={r.kanal} className="border-b border-slate-50 last:border-0" data-testid={`row-canvas-${i}`}>
                    <td className="py-2 font-medium text-slate-800">{r.kanal}</td>
                    <td className="text-right tabular-nums">{r.ordre}</td>
                    <td className="text-right tabular-nums font-semibold">{r.omsetning}</td>
                    <td className="text-right tabular-nums text-slate-600">{r.aov}</td>
                    <td className="text-right tabular-nums text-slate-600">{r.konv}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Innstillinger" subtitle="Tilpass valgt visualisering" className="col-span-3">
          <div className="space-y-4 text-sm">
            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Type</div>
              <select className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-700" data-testid="select-chart-type">
                <option>Linjegraf</option>
                <option>Stolper</option>
                <option>Tabell</option>
                <option>Donut</option>
              </select>
            </div>

            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">X-akse</div>
              <select className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-700" data-testid="select-x-axis">
                <option>Dato (dag)</option>
                <option>Dato (uke)</option>
                <option>Kanal</option>
                <option>Produktkategori</option>
              </select>
            </div>

            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Y-akse</div>
              <select className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-700" data-testid="select-y-axis">
                <option>Omsetning (NOK)</option>
                <option>Antall ordre</option>
                <option>AOV</option>
                <option>Konvertering %</option>
              </select>
            </div>

            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Gruppering</div>
              <select className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-700" data-testid="select-group-by">
                <option>Per kanal</option>
                <option>Per produkt</option>
                <option>Per kunde-segment</option>
                <option>Ingen</option>
              </select>
            </div>

            <div>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Fargetema</div>
              <div className="flex gap-1.5">
                {["#0891B2", "#2563EB", "#7C3AED", "#DB2777", "#059669", "#F59E0B"].map((c) => (
                  <button
                    key={c}
                    className="w-6 h-6 rounded-full border-2 border-slate-200 hover:border-slate-400"
                    style={{ background: c, borderColor: c === accent.hex ? "#0891B2" : undefined }}
                    data-testid={`btn-color-${c.replace("#", "")}`}
                    aria-label={`Fargetema ${c}`}
                  />
                ))}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Planlagt levering</div>
              <label className="flex items-center justify-between text-slate-700 mb-1.5" data-testid="toggle-daily">
                <span>Daglig kl. 08:00</span>
                <input type="checkbox" className="rounded border-slate-300" data-testid="checkbox-daily" />
              </label>
              <label className="flex items-center justify-between text-slate-700 mb-2.5" data-testid="toggle-weekly">
                <span>Ukentlig (man.)</span>
                <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid="checkbox-weekly" />
              </label>
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Mottakere</div>
              <div className="flex flex-wrap gap-1.5">
                {recipientChips.map((r, i) => (
                  <span
                    key={r}
                    className={`text-[11px] px-2 py-1 rounded ${i === recipientChips.length - 1 ? "border border-dashed border-slate-300 text-slate-500" : `${accent.soft} ${accent.text}`}`}
                    data-testid={`chip-recipient-${i}`}
                  >
                    {r}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
