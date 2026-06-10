import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, markedNav } from "./_shell";

const accent = ACCENTS.pink;

type FlowStatus = "ok" | "warn" | "crit" | "info" | "neutral";

const flows: { n: string; trigger: string; antall: number; ctr: string; konv: string; status: FlowStatus; statusLabel: string }[] = [
  {
    n: "Forlatt-handlevogn SMS",
    trigger: "30 min etter forlatt vogn",
    antall: 624,
    ctr: "18.4%",
    konv: "9.2%",
    status: "ok",
    statusLabel: "Aktiv",
  },
  {
    n: "Ordre-bekreftelse",
    trigger: "Umiddelbart etter ordre",
    antall: 412,
    ctr: "—",
    konv: "—",
    status: "ok",
    statusLabel: "Aktiv",
  },
  {
    n: "Levering-varsel",
    trigger: "Når PostNord har pakken",
    antall: 287,
    ctr: "12.6%",
    konv: "—",
    status: "ok",
    statusLabel: "Aktiv",
  },
  {
    n: "Vinn-tilbake 60 dg",
    trigger: "60 dg uten kjøp + samtykke",
    antall: 142,
    ctr: "8.2%",
    konv: "3.4%",
    status: "ok",
    statusLabel: "Aktiv",
  },
  {
    n: "Lager-tilbake-varsel",
    trigger: "Produkt på ønskeliste tilbake",
    antall: 64,
    ctr: "24.6%",
    konv: "16.2%",
    status: "warn",
    statusLabel: "Trenger grep",
  },
  {
    n: "Bursdags-rabatt SMS",
    trigger: "På bursdag kl 09:00",
    antall: 38,
    ctr: "32.4%",
    konv: "18.6%",
    status: "ok",
    statusLabel: "Aktiv",
  },
];

const toppCtr = [32, 24, 18, 12, 8, 6, 4];
const toppCtrLabels = ["Burs", "Lager", "Forl", "Lev", "Vinn", "Best", "Fakt"];

const ytelseRader = [
  { n: "Forlatt-handlevogn", sendt: "1 248", ctr: "18.4%", konv: "9.2%", inntekt: "kr 38 200" },
  { n: "Ordre-bekreftelse", sendt: "824", ctr: "—", konv: "—", inntekt: "—" },
  { n: "Levering-varsel", sendt: "574", ctr: "12.6%", konv: "—", inntekt: "—" },
  { n: "Vinn-tilbake 60 dg", sendt: "284", ctr: "8.2%", konv: "3.4%", inntekt: "kr 8 400" },
  { n: "Lager-tilbake-varsel", sendt: "128", ctr: "24.6%", konv: "16.2%", inntekt: "kr 12 600" },
  { n: "Bursdags-rabatt", sendt: "76", ctr: "32.4%", konv: "18.6%", inntekt: "kr 14 800" },
];

export default function SmsFlows() {
  return (
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "SMS-flows"]}
      pageTitle="SMS-flows"
      pageSubtitle="6 aktive SMS-flows · 3 134 sendt siste 30 dager"
      nav={markedNav("sms")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-templates">▤ Maler</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-sms-flow">+ Ny SMS-flow</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">SMS-automatisering</div>
        <div className="text-sm text-slate-500 mt-0.5">Klaviyo-SMS · 6 aktive flows · samtykke-grad 64% av e-post-listen.</div>
      </div>

      <div
        className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-[12px] text-amber-800"
        role="status"
        data-testid="banner-sms-disclaimer"
      >
        <span className="font-semibold">Ikke koblet ennå:</span> SMS-flow-API-et er ikke aktivert i denne instansen. Tallene under er en illustrasjon
        av strukturen — koble Klaviyo-SMS for ekte tall.
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE FLOWS" value="6" sub="1 utkast" delta="+1 denne måneden" deltaTone="up" icon="↻" />
        <KpiCard accent={accent} label="SENDT 30 DG" value="3 134" sub="SMS" delta="+12% MoM" deltaTone="up" icon="◇" />
        <KpiCard accent={accent} label="SNITT CTR" value="14%" sub="link-klikk" delta="+1.4pp" deltaTone="up" icon="◎" />
        <KpiCard accent={accent} label="INNTEKT 30 DG" value="74k" sub="NOK fra SMS" delta="+18% MoM" deltaTone="up" icon="$" />
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "LAGER-VARSEL TRØBLER", text: "Lager-tilbake-flow har 14% bounce-rate siste 7 d", sub: "Sjekk telefonnummer-validering — 8 ugyldige numre i logg." },
          { tone: "mulighet", label: "BURSDAGS-FLOW SKINNER", text: "Bursdag-SMS gir 32% CTR — best av alle flows", sub: "Vurder å forskyve sendetidspunkt fra 09:00 til 11:00 (test pågår)." },
        ]}
      />

      <Card
        title="SMS-flows"
        subtitle="Sortert etter volum siste 30 dager"
        action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-sms-flows">Se alle 6 →</button>}
      >
        <ul className="divide-y divide-slate-100">
          {(flows ?? []).map((f, i) => (
            <li
              key={i}
              className="py-3.5 flex items-center gap-4 hover:bg-slate-50 -mx-3 px-3 rounded transition"
              data-testid={`row-sms-flow-${i}`}
            >
              <div className="w-9 h-9 rounded-md bg-pink-50 text-pink-600 grid place-items-center text-sm shrink-0">◇</div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-slate-800" data-testid={`text-sms-name-${i}`}>{f.n}</span>
                  <StatusPill tone={f.status}>{f.statusLabel}</StatusPill>
                </div>
                <div className="text-[11px] text-slate-500 mt-1" data-testid={`text-sms-trigger-${i}`}>Utløser: {f.trigger}</div>
              </div>
              <div className="text-right shrink-0 w-20">
                <div className="text-[11px] text-slate-500">Sendt 30d</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums" data-testid={`text-sms-sent-${i}`}>{f.antall.toLocaleString("no-NO")}</div>
              </div>
              <div className="text-right shrink-0 w-16">
                <div className="text-[11px] text-slate-500">CTR</div>
                <div className="text-sm font-semibold text-slate-800 tabular-nums">{f.ctr}</div>
              </div>
              <div className="text-right shrink-0 w-16">
                <div className="text-[11px] text-slate-500">Konv.</div>
                <div className={`text-sm font-semibold ${accent.text} tabular-nums`}>{f.konv}</div>
              </div>
              <button className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700 shrink-0" data-testid={`btn-edit-sms-${i}`}>Rediger →</button>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Topp 7 SMS — CTR"
          subtitle="Siste 30 dager (%)"
          className="col-span-6"
        >
          <Bars data={toppCtr} color={accent.hex} labels={toppCtrLabels} height={160} highlight={0} />
          <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            Topper: <span className="font-semibold text-slate-800">Bursdags-rabatt</span> 32% CTR · 4× snittet for transaksjons-SMS.
          </div>
        </Card>

        <Card
          title="Ytelse per flow"
          subtitle="Siste 30 dager"
          className="col-span-6"
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Flow</th>
                <th className="text-right">Sendt</th>
                <th className="text-right">CTR</th>
                <th className="text-right">Konv.</th>
                <th className="text-right">Inntekt</th>
              </tr>
            </thead>
            <tbody>
              {(ytelseRader ?? []).map((r, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0" data-testid={`row-sms-perf-${i}`}>
                  <td className="py-2 text-slate-800 font-medium">{r.n}</td>
                  <td className="text-right tabular-nums text-slate-500">{r.sendt}</td>
                  <td className="text-right tabular-nums">{r.ctr}</td>
                  <td className="text-right tabular-nums font-semibold text-slate-800">{r.konv}</td>
                  <td className={`text-right tabular-nums font-semibold ${accent.text}`}>{r.inntekt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </NerveShell>
  );
}
