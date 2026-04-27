import { useCallback } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, NavSection } from "./_shell";
import { FakturaDetaljDrawerOverlay, FakturaRecord } from "./FakturaDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { formatHendelseTidKort, useAlleFakturaHendelser } from "./fakturaHendelser";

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
    { id: "rapport", label: "Rapport-bygger", icon: <span>≡</span> },
    { id: "auto", label: "Automatiseringer", icon: <span>↻</span>, badge: "12" },
  ]},
  { label: "ADMIN", items: [
    { id: "team", label: "Team & roller", icon: <span>◉</span> },
    { id: "innst", label: "Innstillinger", icon: <span>⚙</span>, active: true },
  ]},
];

const tabs = ["Oversikt", "Org-profil", "Faktura & abo", "Domener & lokaler", "Audit-logg", "AI-policies", "Team & roller"];
const activeTab = "Faktura & abo";

type FakturaRow = { nr: string; periode: string; belop: string; status: "ok" | "warn" | "crit"; statusLabel: string; forfall: string };

const fakturaer: FakturaRow[] = [
  { nr: "FAK-2026-04", periode: "Apr 2026", belop: "kr 19 240", status: "warn", statusLabel: "Skyldig",  forfall: "01.05.2026" },
  { nr: "FAK-2026-03", periode: "Mar 2026", belop: "kr 18 820", status: "ok",   statusLabel: "Betalt",   forfall: "01.04.2026" },
  { nr: "FAK-2026-02", periode: "Feb 2026", belop: "kr 18 400", status: "ok",   statusLabel: "Betalt",   forfall: "01.03.2026" },
  { nr: "FAK-2026-01", periode: "Jan 2026", belop: "kr 18 400", status: "ok",   statusLabel: "Betalt",   forfall: "01.02.2026" },
  { nr: "FAK-2025-12", periode: "Des 2025", belop: "kr 18 980", status: "ok",   statusLabel: "Betalt",   forfall: "01.01.2026" },
  { nr: "FAK-2025-11", periode: "Nov 2025", belop: "kr 18 400", status: "ok",   statusLabel: "Betalt",   forfall: "01.12.2025" },
  { nr: "FAK-2025-10", periode: "Okt 2025", belop: "kr 18 400", status: "ok",   statusLabel: "Betalt",   forfall: "01.11.2025" },
  { nr: "FAK-2025-09", periode: "Sep 2025", belop: "kr 17 940", status: "crit", statusLabel: "Forfalt",  forfall: "01.10.2025" },
];

type Forbruk = { label: string; brukt: number; tak: number; enhet: string };

const forbruk: Forbruk[] = [
  { label: "AI-genereringer", brukt: 4200,  tak: 5000,  enhet: "" },
  { label: "API-kall",        brukt: 28400, tak: 50000, enhet: "" },
  { label: "Lagring",         brukt: 12,    tak: 25,    enhet: " GB" },
  { label: "Brukere",         brukt: 12,    tak: 25,    enhet: "" },
];

const betalingsmetoder = [
  { type: "Visa **** 4242",   sub: "Utløper 12/27 · primær",       primary: true  },
  { type: "Apple Pay",        sub: "Backup · @silje@royal-tan.no", primary: false },
  { type: "Faktura-EHF",      sub: "Bedrifts-faktura · 14 dgr",    primary: false },
];

const fakturaMottakere = [
  { navn: "Silje Larsen",   epost: "silje@royal-tan.no",    type: "Faktura",  paa: true  },
  { navn: "Marius Olsen",   epost: "marius@royal-tan.no",   type: "Faktura",  paa: true  },
  { navn: "Henrik Vatn",    epost: "regnskap@royal-tan.no", type: "Faktura",  paa: true  },
  { navn: "Anna Bergersen", epost: "anna@royal-tan.no",     type: "Kvittering", paa: false },
];

function ProgressBar({ brukt, tak }: { brukt: number; tak: number }) {
  const pct = Math.min(100, Math.round((brukt / tak) * 100));
  const tone = pct >= 90 ? "bg-rose-500" : pct >= 75 ? "bg-amber-500" : accent.bg;
  return (
    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
      <div className={`h-full ${tone} rounded-full transition-all`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Switch({ on, idx }: { on: boolean; idx: number }) {
  return (
    <button
      type="button"
      className={`relative w-8 h-4 rounded-full transition ${on ? accent.bg : "bg-slate-300"}`}
      data-testid={`toggle-mottaker-${idx}`}
      aria-pressed={on}
    >
      <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

export default function FakturaAbo() {
  const buildFaktura = (f: FakturaRow): FakturaRecord => ({ id: f.nr, ...f });
  const resolveFaktura = useCallback((id: string): FakturaRecord | null => {
    const f = fakturaer.find((x) => x.nr === id);
    return f ? buildFaktura(f) : null;
  }, []);
  const [valgtFaktura, setValgtFaktura] = useOverlayParam<FakturaRecord>("faktura", resolveFaktura);
  const alleHendelser = useAlleFakturaHendelser();
  return (
    <>
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "Faktura & abo"]}
      pageTitle="Faktura & abo"
      pageSubtitle="Plan, forbruk, fakturahistorikk og betalingsmetoder"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-download-all">↧ Last ned alle PDF</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-change-plan">Endre plan</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Faktura & abo</div>
        <div className="text-sm text-slate-500 mt-0.5">Enterprise-plan · neste faktura 1. mai 2026 · Visa **** 4242</div>
      </div>

      <div className="border-b border-slate-200">
        <div className="flex gap-6 -mb-px">
          {tabs.map((t) => {
            const active = t === activeTab;
            return (
              <button
                key={t}
                className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                data-testid={`tab-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                {t}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIV PLAN"    value="Enterprise" sub="ubegrenset hubs · 25 brukere" delta="aktiv siden jan 2025" deltaTone="neutral" icon="◈" />
        <KpiCard accent={accent} label="MND.PRIS"      value="kr 18 400"  sub="ekskl. AI-bruk og MVA"        delta="+0% siste 12 mnd"     deltaTone="neutral" icon="$" />
        <KpiCard accent={accent} label="NESTE FAKTURA" value="1. mai 2026" sub="estimert kr 19 480"          delta="om 7 dager"           deltaTone="neutral" icon="≡" />
        <KpiCard accent={accent} label="KORT-UTLØP"    value="12/27"      sub="Visa **** 4242"               delta="20 mnd igjen"         deltaTone="up"      icon="◎" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · ÅRLIG BETALING", text: "Bytt til årlig betaling og spar 12% — kr 26 496 i året",                       sub: "Anbefales for alle planer over kr 10 000/mnd. Krever bekreftelse fra fakturaansvarlig." },
          { tone: "advarsel", label: "ADVARSEL · AI-FORBRUK",     text: "AI-genereringer 84% av plan-tak — overskridelse koster kr 0,18 per ekstra kall", sub: "Vurder å oppgradere til Enterprise+ eller justere policies for auto-godkjenning." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Faktura-historikk" subtitle="Siste 8 perioder · 6 betalt · 1 skyldig · 1 forfalt" className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-invoices">Se alle 24 fakturaer →</button>}
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Faktura-nr</th>
                <th className="text-left">Periode</th>
                <th className="text-right">Beløp</th>
                <th className="text-left pl-3">Status</th>
                <th className="text-left">Forfall</th>
                <th className="text-right">PDF</th>
              </tr>
            </thead>
            <tbody>
              {fakturaer.map((f, i) => {
                const radHendelser = alleHendelser[f.nr] ?? [];
                const senesteHendelse = radHendelser[0];
                return (
                <tr
                  key={i}
                  className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50 transition"
                  onClick={() => setValgtFaktura(buildFaktura(f), f.nr)}
                  data-testid={`row-faktura-${i}`}
                >
                  <td className="py-2.5 font-mono text-[12px] text-slate-700">{f.nr}</td>
                  <td className="text-slate-600 text-[12px]">{f.periode}</td>
                  <td className="text-right tabular-nums font-semibold text-slate-800">{f.belop}</td>
                  <td className="pl-3">
                    <div className="flex items-center gap-1.5">
                      <StatusPill tone={f.status}>{f.statusLabel}</StatusPill>
                      {senesteHendelse && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setValgtFaktura(buildFaktura(f), f.nr); }}
                          title={`${radHendelser.length} hendelse${radHendelser.length === 1 ? "" : "r"} · siste ${senesteHendelse.tekst}`}
                          className="inline-flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded px-1.5 py-0.5 hover:bg-emerald-100 transition"
                          data-testid={`badge-hendelse-${i}`}
                        >
                          <span aria-hidden>✓</span>
                          <span>Sendt {formatHendelseTidKort(senesteHendelse.tidspunkt)}</span>
                          {radHendelser.length > 1 && (
                            <span className="text-emerald-600/80 tabular-nums">·{radHendelser.length}</span>
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="text-[11px] text-slate-500 font-mono">{f.forfall}</td>
                  <td className="text-right">
                    <button className={`text-[11px] ${accent.text} hover:underline`} data-testid={`btn-download-pdf-${i}`}>Last ned PDF →</button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        <Card title="Plan & forbruk" subtitle="Periode 01.04.2026 — 30.04.2026" className="col-span-5">
          <div className="border border-slate-200 rounded-md p-4 mb-4 bg-slate-50">
            <div className="flex items-start justify-between mb-2">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Aktiv plan</div>
                <div className="text-lg font-semibold text-slate-900 mt-1">Enterprise</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] tracking-wider text-slate-500 uppercase">Mnd.pris</div>
                <div className="text-lg font-semibold text-slate-900 mt-1">kr 18 400</div>
              </div>
            </div>
            <div className="text-[11px] text-slate-500">Inkluderer alle hubs · 25 brukere · ubegrenset domener</div>
          </div>

          <div className="space-y-3.5">
            {forbruk.map((f, i) => {
              const pct = Math.round((f.brukt / f.tak) * 100);
              return (
                <div key={i} data-testid={`forbruk-row-${i}`}>
                  <div className="flex items-center justify-between text-[12px] mb-1">
                    <span className="text-slate-700 font-medium">{f.label}</span>
                    <span className="text-slate-500 tabular-nums">{f.brukt.toLocaleString("nb-NO")}{f.enhet} / {f.tak.toLocaleString("nb-NO")}{f.enhet} <span className="text-slate-400 ml-1">({pct}%)</span></span>
                  </div>
                  <ProgressBar brukt={f.brukt} tak={f.tak} />
                </div>
              );
            })}
          </div>

          <div className="flex gap-2 mt-5">
            <button className="flex-1 text-[12px] border border-slate-200 rounded-md py-2 hover:bg-slate-50" data-testid="btn-compare-plans">Sammenlign planer</button>
            <button className={`flex-1 text-[12px] ${accent.bg} text-white rounded-md py-2`} data-testid="btn-upgrade-plan">Endre plan</button>
          </div>
        </Card>

        <Card title="Betalingsmetoder" subtitle="3 registrerte metoder" className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-add-payment">+ Legg til metode</button>}
        >
          <ul className="divide-y divide-slate-100">
            {betalingsmetoder.map((m, i) => (
              <li key={i} className="py-3 flex items-center gap-3" data-testid={`payment-row-${i}`}>
                <div className="w-10 h-7 rounded bg-slate-100 grid place-items-center text-[10px] font-bold text-slate-600">{m.type.split(" ")[0].slice(0, 4).toUpperCase()}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800">{m.type}</div>
                  <div className="text-[11px] text-slate-500">{m.sub}</div>
                </div>
                {m.primary
                  ? <StatusPill tone="ok">Primær</StatusPill>
                  : <button className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-set-primary-${i}`}>Sett som primær</button>
                }
                <button className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-payment-${i}`}>Slett</button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Faktura-mottakere" subtitle="4 mottakere · 3 aktive" className="col-span-5"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-add-recipient">+ Legg til</button>}
        >
          <ul className="divide-y divide-slate-100">
            {fakturaMottakere.map((m, i) => (
              <li key={i} className="py-3 flex items-center gap-3" data-testid={`mottaker-row-${i}`}>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-slate-800 truncate">{m.navn}</div>
                  <div className="text-[11px] text-slate-500 truncate">{m.epost}</div>
                </div>
                <StatusPill tone={m.type === "Faktura" ? "info" : "neutral"}>{m.type}</StatusPill>
                <Switch on={m.paa} idx={i} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
    {valgtFaktura && <FakturaDetaljDrawerOverlay record={valgtFaktura} onClose={() => setValgtFaktura(null)} />}
    </>
  );
}
