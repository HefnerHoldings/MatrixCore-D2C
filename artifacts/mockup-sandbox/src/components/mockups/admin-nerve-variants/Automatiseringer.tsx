import { useCallback } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS, NavSection } from "./_shell";
import { AutomatiseringRegelDrawerOverlay, AutomatiseringRegelRecord } from "./AutomatiseringRegelDrawer";
import { useOverlayParam } from "./useOverlayParam";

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
    { id: "auto", label: "Automatiseringer", icon: <span>↻</span>, badge: "12", active: true },
  ]},
  { label: "ADMIN", items: [
    { id: "team", label: "Team & roller", icon: <span>◉</span> },
    { id: "innst", label: "Innstillinger", icon: <span>⚙</span> },
  ]},
];

type Rule = {
  navn: string;
  trigger: string;
  betingelse?: string;
  handling: string;
  kjor7d: number;
  suksess: string;
  sist: string;
  status: "ok" | "warn";
  on: boolean;
};

const rules: Rule[] = [
  { navn: "Send SMS når ordre står over 4 timer", trigger: "Ordre i Behandles ≥ 4 t", betingelse: "har telefonnr", handling: "Send SMS via Twilio", kjor7d: 38, suksess: "100%", sist: "for 12 min", status: "ok", on: true },
  { navn: "Auto-godkjenn lav-risiko anmeldelser",   trigger: "Ny anmeldelse",            betingelse: "rating ≥ 4 og ingen banneord", handling: "Publiser på produktside", kjor7d: 142, suksess: "98%", sist: "for 4 min", status: "ok", on: true },
  { navn: "Refusjon ved tomgangs-abonnement",       trigger: "Kortet feiler 3x",          betingelse: "ingen aktivitet 30 d",         handling: "Pause + e-post",          kjor7d: 8,   suksess: "100%", sist: "for 2 t",  status: "ok", on: true },
  { navn: "Re-synker Shopify ved gap",              trigger: "Webhook-gap > 5 min",       handling: "Full re-synk",                                                          kjor7d: 4,   suksess: "75%",  sist: "for 38 min", status: "warn", on: true },
  { navn: "Skalér kampanje ved ROAS > 4",           trigger: "Kampanje-rapport (daglig)", betingelse: "ROAS > 4 i 7 d",               handling: "+20% budsjett",           kjor7d: 6,   suksess: "100%", sist: "i går 08:00", status: "ok", on: true },
  { navn: "Fyll opp lager fra Anwar",               trigger: "Lager < 50 stk",            betingelse: "salgshastighet > 5/dag",       handling: "Send PO til Anwar",       kjor7d: 12,  suksess: "92%",  sist: "for 6 t",  status: "ok", on: true },
  { navn: "Send takke-mail etter første ordre",     trigger: "Ny kunde-ordre",            betingelse: "ordrenr 1",                    handling: "E-post fra Klaviyo",      kjor7d: 78,  suksess: "100%", sist: "for 18 min", status: "ok", on: true },
  { navn: "Pause sliten annonse",                   trigger: "Annonse-rapport",           betingelse: "frekvens > 4 og CTR < 1%",     handling: "Pause i Meta Ads",        kjor7d: 18,  suksess: "100%", sist: "i går 16:42", status: "ok", on: false },
];

const runsPerRule = [38, 142, 8, 4, 6, 12, 78, 18];
const runsLabels = ["SMS-4t", "Anm.", "Refus.", "Re-synk", "Skalér", "Lager", "Takk", "Pause"];

const failedRuns = [
  { tid: "for 38 min", regel: "Re-synker Shopify ved gap", feil: "Tidsavbrudd (504) — webhook-endepunkt nådde ikke målet på 30 sek" },
  { tid: "for 4 t",    regel: "Re-synker Shopify ved gap", feil: "Rate-grense (429) — Shopify Admin API begrenser til 40 req/s" },
  { tid: "i går 14:08", regel: "Fyll opp lager fra Anwar",   feil: "Anwar API returnerte 500 — manuell PO sendt manuelt" },
  { tid: "i går 09:22", regel: "Auto-godkjenn anmeldelser",   feil: "Banneord-deteksjon timeout — anmeldelse ble lagt i kø" },
];

function Pipeline({ trigger, betingelse, handling }: { trigger: string; betingelse?: string; handling: string }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="text-[10px] tracking-wider text-blue-600 font-mono">TR</span>
      <span className="text-[11px] px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">{trigger}</span>
      {betingelse && (
        <>
          <span className="text-slate-300 text-xs">→</span>
          <span className="text-[10px] tracking-wider text-slate-500 font-mono">BT</span>
          <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">{betingelse}</span>
        </>
      )}
      <span className="text-slate-300 text-xs">→</span>
      <span className="text-[10px] tracking-wider text-emerald-600 font-mono">HD</span>
      <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-100">{handling}</span>
    </div>
  );
}

function Toggle({ on, idx }: { on: boolean; idx: number }) {
  return (
    <button
      type="button"
      className={`relative w-8 h-4 rounded-full transition ${on ? accent.bg : "bg-slate-300"}`}
      data-testid={`toggle-rule-${idx}`}
      aria-pressed={on}
    >
      <span
        className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`}
      />
    </button>
  );
}

export default function Automatiseringer() {
  const buildRegel = (idx: number): AutomatiseringRegelRecord => ({ id: String(idx), ...rules[idx] });
  const resolveRegel = useCallback((id: string): AutomatiseringRegelRecord | null => {
    const idx = parseInt(id, 10);
    if (isNaN(idx) || idx < 0 || idx >= rules.length) return null;
    return buildRegel(idx);
  }, []);
  const [valgtRegel, setValgtRegel] = useOverlayParam<AutomatiseringRegelRecord>("regel", resolveRegel);
  return (
    <>
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Automatiseringer"]}
      pageTitle="Automatiseringer"
      pageSubtitle="Regler som kjører på tvers av alle 4 hubs — uten manuell innblanding"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-rule">↧ Importer regel</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-automation">+ Ny automatisering</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Aktive regler</div>
        <div className="text-sm text-slate-500 mt-0.5">12 aktive · 412 kjøringer siste 24 timer · 28 t spart i automatisert arbeid</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE REGLER"  value="12"  sub="av 18 totalt"            delta="+2 denne mnd"      deltaTone="up"      icon="↻" />
        <KpiCard accent={accent} label="KJØRINGER 24t"  value="412" sub="snitt 384/døgn"          delta="+7% vs forrige uke" deltaTone="up"     icon="◎" />
        <KpiCard accent={accent} label="FEILEDE"        value="3"   sub="2 i Re-synk · 1 Anwar"   delta="-2 vs i går"       deltaTone="up"      icon="!" />
        <KpiCard accent={accent} label="SPARTE TIMER"   value="28"  sub="manuelt arbeid (anslag)" delta="+4 denne uka"      deltaTone="up"      icon="✓" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET", text: "AI har funnet 3 nye automatiserings-mønstre i loggene siste 30 dager",       sub: "Foreslår: «Auto-arkiver fullførte ordre etter 90 dager», «Fjern test-kunder», «Pause sliten e-post-flow»." },
          { tone: "advarsel", label: "ADVARSEL", text: "Re-synker Shopify ved gap har 25% feilrate — Shopify rate-limit er antatt årsak", sub: "Vurder å legge til tilbaketrekks-betingelse «vent 60 sek ved 429» — ferdig utkast klart." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Regler" subtitle="8 av 12 aktive regler" className="col-span-12"
          action={
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Søk i regler…"
                className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 w-48 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                data-testid="input-search-rules"
              />
              <select className="text-[11px] border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-600" data-testid="select-rules-filter">
                <option>Alle hubs</option>
                <option>Nettbutikk</option>
                <option>Innhold</option>
                <option>Markedsføring</option>
                <option>Koblinger</option>
              </select>
            </div>
          }
        >
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2 w-[36%]">Regel</th>
                <th className="text-left">Pipeline</th>
                <th className="text-right">Kjør. 7d</th>
                <th className="text-right">Suksess</th>
                <th className="text-right">Sist kjørt</th>
                <th className="text-left pl-3">Status</th>
                <th className="text-center">På/av</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r, i) => (
                <tr
                  key={i}
                  className="border-b border-slate-50 last:border-0 align-top cursor-pointer hover:bg-slate-50 transition"
                  onClick={() => setValgtRegel(buildRegel(i), String(i))}
                  data-testid={`row-rule-${i}`}
                >
                  <td className="py-3 font-medium text-slate-800">{r.navn}</td>
                  <td className="py-3"><Pipeline trigger={r.trigger} betingelse={r.betingelse} handling={r.handling} /></td>
                  <td className="py-3 text-right tabular-nums">{r.kjor7d}</td>
                  <td className="py-3 text-right tabular-nums text-slate-700">{r.suksess}</td>
                  <td className="py-3 text-right text-[11px] text-slate-500 font-mono whitespace-nowrap">{r.sist}</td>
                  <td className="py-3 pl-3"><StatusPill tone={r.status}>{r.status === "ok" ? "OK" : "Treg"}</StatusPill></td>
                  <td className="py-3 text-center"><Toggle on={r.on} idx={i} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Kjøringer per regel" subtitle="Siste 7 dager · topp 8" className="col-span-6">
          <Bars data={runsPerRule} color={accent.hex} labels={runsLabels} height={160} highlight={1} />
          <div className="flex justify-between text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
            <div>Total: <span className="font-semibold text-slate-800">2 884 kjøringer</span></div>
            <div>Topp: <span className="font-semibold text-slate-800">Anm. — 142</span></div>
          </div>
        </Card>

        <Card title="Siste feilede kjøringer" subtitle="4 av 3 feilede siste 24 t" className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-view-error-log">Se hele logg →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {failedRuns.map((f, i) => (
              <li key={i} className="py-3 flex items-start gap-3" data-testid={`row-failed-${i}`}>
                <span className="w-2 h-2 rounded-full bg-rose-500 mt-1.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-sm font-medium text-rose-700 truncate">{f.regel}</span>
                    <span className="text-[11px] text-slate-400 font-mono whitespace-nowrap">{f.tid}</span>
                  </div>
                  <div className="text-[12px] text-slate-600">{f.feil}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
    {valgtRegel && <AutomatiseringRegelDrawerOverlay record={valgtRegel} onClose={() => setValgtRegel(null)} />}
    </>
  );
}
