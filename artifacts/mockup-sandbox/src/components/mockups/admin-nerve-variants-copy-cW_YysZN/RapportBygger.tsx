import { NerveShell, AiInsightRow, Card, LineChart, StatusPill, ACCENTS } from "./_shell";
import { useHubFromQuery, navForHub, type HubName } from "./useHubContext";
import { useChannelSplit, useMonthlyRevenue, useOrderStats, formatNok } from "../../../hooks/useAdminApi";

const HUB_ACCENT: Record<HubName, keyof typeof ACCENTS> = {
  matrixcore: "cyan",
  nettbutikk: "blue",
  innhold: "violet",
  marked: "pink",
  koblinger: "emerald",
};

const HUB_CRUMB: Record<HubName, string> = {
  matrixcore: "MatrixCore",
  nettbutikk: "Nettbutikk",
  innhold: "Innhold & SEO",
  marked: "Marked & vekst",
  koblinger: "Koblinger",
};

type FieldGroup = { label: string; color: string; soft: string; fields: string[] };

const fieldGroups: FieldGroup[] = [
  { label: "ORDRE",     color: "text-blue-700",    soft: "bg-blue-50",    fields: ["ordrenummer", "beløp", "kunde", "status", "kanal", "dato"] },
  { label: "PRODUKT",   color: "text-emerald-700", soft: "bg-emerald-50", fields: ["navn", "SKU", "kategori", "lagerbeholdning", "pris", "kostpris"] },
  { label: "KAMPANJE",  color: "text-pink-700",    soft: "bg-pink-50",    fields: ["navn", "ROAS", "spend", "konverteringer", "CPA", "CTR"] },
  { label: "ARTIKKEL",  color: "text-violet-700",  soft: "bg-violet-50",  fields: ["tittel", "visninger", "CTR", "konvertering", "publisert", "forfatter"] },
];

const filterChips = ["Periode: Siste 30 d", "Plattform: Alle", "Valuta: NOK", "Eksklusive returnerte"];
const recipientChips = ["silje@royal-tan.no", "marius@royal-tan.no", "⊕ legg til"];

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn"
    ? "bg-amber-50 border-amber-200 text-amber-800"
    : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

export default function RapportBygger() {
  const hub = useHubFromQuery() ?? "matrixcore";
  const accent = ACCENTS[HUB_ACCENT[hub]];

  const channelQ = useChannelSplit(30);
  const revenueQ = useMonthlyRevenue(12);
  const statsQ = useOrderStats(30);

  const channels = channelQ.data?.channels || [];
  const revenue = revenueQ.data;
  const stats = statsQ.data;

  return (
    <NerveShell
      activeHub={hub}
      brand="Ditt Produkt"
      productName={hub === "matrixcore" ? "MATRIXCORE" : "MATRIX"}
      pageCrumbs={[HUB_CRUMB[hub], "Rapport-bygger"]}
      pageTitle="Rapport-bygger"
      pageSubtitle="Bygg, lagre og planlegg rapporter på tvers av alle hubs"
      nav={navForHub(hub, "rapport")}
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
        <div className="text-sm text-slate-500 mt-0.5">
          {stats ? `${stats.totalOrders} ordre · ${formatNok(stats.totalRevenue)} kr omsetning · snitt ${formatNok(stats.averageOrderValue)} kr/ordre.` : "Henter rapport-data…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        {[
          { slug: "salg-mnd",   title: "Salg-månedsrapport", desc: "Inntekt, ROAS, topp-produkter",        used: "Mal",     bar: "bg-cyan-500" },
          { slug: "roas-kanal", title: "ROAS pr kanal",       desc: "Meta vs Google vs TikTok vs E-post",   used: "Mal",     bar: "bg-pink-500" },
          { slug: "innhold",    title: "Innhold-ytelse",      desc: "Topp-artikler, SEO-vekst, AI-bidrag",  used: "Mal",     bar: "bg-violet-500" },
          { slug: "kohort",     title: "Kunde-kohort",        desc: "MRR-bevegelse, churn, LTV",            used: "Mal",     bar: "bg-blue-500" },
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

      <Card title="Mine planlagte rapporter" subtitle="Visuell — backend mangler scheduler-tabell" className="col-span-12"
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
              { name: "Salg-månedsrapport",       schedule: "Månedlig 1. kl 07:00",  recipients: ["AB", "MO", "SE"], extra: 0, format: "PDF",   tone: "info" as const,    last: "—" },
              { name: "ROAS pr kanal — uke",      schedule: "Hver mandag 08:00",     recipients: ["MO", "HV"],       extra: 2, format: "Excel", tone: "ok" as const,      last: "—" },
              { name: "Topp-artikler ukentlig",   schedule: "Hver fredag 16:00",     recipients: ["AB", "IH"],       extra: 0, format: "PDF",   tone: "info" as const,    last: "—" },
              { name: "Lager — lavbeholdning",    schedule: "Daglig 06:30",          recipients: ["LP", "MO"],       extra: 4, format: "CSV",   tone: "neutral" as const, last: "—" },
              { name: "Kunde-kohort kvartal",     schedule: "Kvartalsvis 1. kl 09",  recipients: ["AB"],             extra: 0, format: "Excel", tone: "ok" as const,      last: "—" },
            ].map((r, i) => (
              <tr key={r.name} className="border-b border-slate-50 last:border-0" data-testid={`row-schedule-${i}`}>
                <td className="py-3 font-medium text-slate-800">{r.name}</td>
                <td className="text-[12px] text-slate-600">{r.schedule}</td>
                <td>
                  <div className="flex items-center">
                    <div className="flex -space-x-1.5">
                      {(r.recipients ?? []).map((init, j) => (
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
          { tone: "mulighet", label: "MULIGHET",
            text: revenue ? `Omsetning siste 12 mnd: ${formatNok(revenue.current.reduce((s, n) => s + n, 0))} kr` : "Henter…",
            sub: "Sett opp planlagt månedsrapport for omsetnings-trend." },
          { tone: "advarsel", label: "TIPS",
            text: channels.length > 0 ? `${channels.length} kanaler i datasettet — bruk linjegraf for trend, donut for fordeling` : "Ingen kanal-data ennå",
            sub: "Bytt visualisering i Innstillinger til høyre." },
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
            {(fieldGroups ?? []).map((g) => (
              <div key={g.label}>
                <div className={`text-[10px] tracking-wider ${g.color} uppercase font-semibold mb-1.5`}>{g.label}</div>
                <ul className="space-y-1">
                  {(g.fields ?? []).map((f, i) => (
                    <li
                      key={f}
                      className="flex items-center gap-2 px-2 py-1.5 text-[12px] text-slate-700 border border-slate-200 rounded hover:bg-slate-50 cursor-grab"
                      data-testid={`field-${(g.label ?? "").toLowerCase()}-${i}`}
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
            {(filterChips ?? []).map((c, i) => (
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
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Linjegraf · omsetning per måned (siste 12)</div>
            {revenueQ.isLoading && <StateNote testId="state-rev-loading">Henter omsetning…</StateNote>}
            {revenueQ.isError && <StateNote testId="state-rev-error" tone="warn">Feil: {(revenueQ.error as Error).message}</StateNote>}
            {revenue && <LineChart series={(revenue.current ?? []).map((v) => Math.round(v / 1000))} color={accent.hex} labels={(revenue.labels ?? []).map((l) => l.slice(0, 3))} height={200} />}
          </div>

          <div className="mt-4">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Datatabell — kanal-fordeling</div>
            {channelQ.isLoading && <StateNote testId="state-ch-loading">Henter kanal-data…</StateNote>}
            {channelQ.isError && <StateNote testId="state-ch-error" tone="warn">Feil: {(channelQ.error as Error).message}</StateNote>}
            {channelQ.isSuccess && channels.length === 0 && <StateNote testId="state-ch-empty">Ingen kanal-data tilgjengelig.</StateNote>}
            {channels.length > 0 && (
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2">Kanal</th>
                    <th className="text-right">Ordre</th>
                    <th className="text-right">Omsetning</th>
                    <th className="text-right">AOV</th>
                    <th className="text-right">Andel</th>
                  </tr>
                </thead>
                <tbody>
                  {(channels ?? []).map((r, i) => {
                    const aov = r.orders > 0 ? r.revenue / r.orders : 0;
                    const total = channels.reduce((s, c) => s + c.revenue, 0);
                    const share = total > 0 ? (r.revenue / total) * 100 : 0;
                    return (
                      <tr key={r.channel} className="border-b border-slate-50 last:border-0" data-testid={`row-canvas-${i}`}>
                        <td className="py-2 font-medium text-slate-800">{r.channel}</td>
                        <td className="text-right tabular-nums">{r.orders}</td>
                        <td className="text-right tabular-nums font-semibold">{formatNok(r.revenue)}</td>
                        <td className="text-right tabular-nums text-slate-600">{formatNok(aov)}</td>
                        <td className="text-right tabular-nums text-slate-600">{(share ?? 0).toFixed(1)} %</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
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
                {(recipientChips ?? []).map((r, i) => (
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
