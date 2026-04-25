import { useCallback } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, ACCENTS, NavSection } from "./_shell";
import { AiPolicyDetaljDrawerOverlay, AiPolicyRecord } from "./AiPolicyDetaljDrawer";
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
    { id: "auto", label: "Automatiseringer", icon: <span>↻</span>, badge: "12" },
  ]},
  { label: "ADMIN", items: [
    { id: "team", label: "Team & roller", icon: <span>◉</span> },
    { id: "innst", label: "Innstillinger", icon: <span>⚙</span>, active: true },
  ]},
];

const tabs = ["Oversikt", "Org-profil", "Faktura & abo", "Domener & lokaler", "Audit-logg", "AI-policies", "Team & roller"];
const activeTab = "AI-policies";

type Policy = {
  bruksomrade: string;
  modell: string;
  begrensninger: string[];
};

const policies: Policy[] = [
  { bruksomrade: "Artikkel-generering",   modell: "Claude Sonnet 4.5", begrensninger: ["Maks 3 000 tokens/forespørsel", "Krever menneske-godkjenning over 1 500 ord"] },
  { bruksomrade: "Produkt-tekster",       modell: "Claude Haiku",      begrensninger: ["Auto-godkjenn under 200 ord", "Sjekk for banneord"] },
  { bruksomrade: "Anmeldelse-moderering", modell: "Claude Haiku",      begrensninger: ["Auto-godkjenn ≥ 4★ uten flagg"] },
  { bruksomrade: "E-post emnelinje",      modell: "Claude Haiku",      begrensninger: ["Maks 60 tegn", "3 varianter"] },
  { bruksomrade: "Bilde-generering",      modell: "DALL-E 3",          begrensninger: ["Maks 50 bilder/dag", "Krever brand-style guide"] },
  { bruksomrade: "Kunde-respons utkast",  modell: "Claude Sonnet 4.5", begrensninger: ["Krever menneske-godkjenning før send"] },
  { bruksomrade: "Ad-creative tekst",     modell: "Claude Sonnet 4.5", begrensninger: ["Krever brand-guide-context"] },
  { bruksomrade: "Datafortolkning",       modell: "Claude Sonnet 4.5", begrensninger: ["Read-only DB-tilgang"] },
];

const forbrukData   = [1840, 1120, 980, 340];
const forbrukLabels = ["Sonnet", "Haiku", "GPT-4o", "DALL-E"];
const forbrukNok    = ["kr 1 840", "kr 1 120", "kr 980", "kr 340"];

const dagligGrenser = [
  { modell: "Claude Sonnet 4.5", verdi: 800,  maks: 1500 },
  { modell: "Claude Haiku",      verdi: 2400, maks: 5000 },
  { modell: "GPT-4o",            verdi: 320,  maks: 800  },
];

const roller = ["Admin", "Redaktør", "Analytiker", "Lese"];
const aiOmrader = ["Tekst", "Bilde", "Data", "Kunde-svar"];
const tilgangMatrix: boolean[][] = [
  [true, true, true, true],   // Admin
  [true, true, false, true],  // Redaktør
  [false, false, true, false],// Analytiker
  [false, false, false, false],// Lese
];

type Sikkerhet = { navn: string; beskrivelse: string; paa: boolean };
const sikkerhetsregler: Sikkerhet[] = [
  { navn: "PII-redaksjon",                       beskrivelse: "Maskerer e-post, telefon og personnr i prompts før de sendes til modell.", paa: true },
  { navn: "Sjekk for promtinjeksjon",            beskrivelse: "Heuristisk + AI-basert sjekk av input mot kjente injeksjons-mønstre.",     paa: true },
  { navn: "Audit-logg av alle prompt + respons", beskrivelse: "Lagrer komplett spor i 90 dager (justérbart i innstillinger).",            paa: true },
  { navn: "Blokker eksterne lekkasjer",          beskrivelse: "Hindrer at AI-modell kaller ukjente domener (URL-allowlist håndheves).",   paa: true },
];

function Toggle({ on, idx, label }: { on: boolean; idx: string; label: string }) {
  return (
    <button
      type="button"
      className={`relative w-8 h-4 rounded-full transition shrink-0 ${on ? accent.bg : "bg-slate-300"}`}
      data-testid={`toggle-${idx}`}
      aria-pressed={on}
      aria-label={label}
    >
      <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

function Slider({ value, max, idx }: { value: number; max: number; idx: string }) {
  const pct = Math.round((value / max) * 100);
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-1.5 bg-slate-100 rounded-full relative">
        <div className={`absolute left-0 top-0 h-full ${accent.bg} rounded-full`} style={{ width: `${pct}%` }} />
        <div
          className={`absolute top-1/2 -translate-y-1/2 w-3 h-3 ${accent.bg} rounded-full ring-2 ring-white shadow`}
          style={{ left: `calc(${pct}% - 6px)` }}
          data-testid={`slider-handle-${idx}`}
        />
      </div>
      <div className="text-[11px] text-slate-600 tabular-nums w-24 text-right font-mono">{value} / {max}</div>
    </div>
  );
}

const slugifyPolicy = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export default function AiPolicies() {
  const buildPolicy = (p: Policy): AiPolicyRecord => ({
    id: slugifyPolicy(p.bruksomrade),
    bruksomrade: p.bruksomrade,
    modell: p.modell,
    begrensninger: p.begrensninger,
  });
  const resolvePolicy = useCallback((id: string): AiPolicyRecord | null => {
    const p = policies.find((x) => slugifyPolicy(x.bruksomrade) === id);
    return p ? buildPolicy(p) : null;
  }, []);
  const [valgtPolicy, setValgtPolicy] = useOverlayParam<AiPolicyRecord>("policy", resolvePolicy);
  return (
    <>
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Innstillinger", "AI-policies"]}
      pageTitle="AI-policies"
      pageSubtitle="Hvilke modeller, hvilke begrensninger, hvem som får bruke hva"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-test-policy">↗ Test policy</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-add-policy">+ Ny policy</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">AI-policies</div>
        <div className="text-sm text-slate-500 mt-0.5">12 aktive policies · kr 4 280 brukt denne mnd · 84% auto-godkjent</div>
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
        <KpiCard accent={accent} label="AKTIVE POLICIES"     value="12"       sub="2 utkast venter"        delta="+2 denne mnd"   deltaTone="up"   icon="◇" />
        <KpiCard accent={accent} label="MND-FORBRUK"         value="kr 4 280" sub="68% av plan-tak"        delta="+12% vs forrige mnd" deltaTone="down" icon="$" />
        <KpiCard accent={accent} label="BLOKKERTE 7d"        value="14"       sub="policies forhindret kjøring" delta="+4 vs forrige uke" deltaTone="up"   icon="⚠" />
        <KpiCard accent={accent} label="AUTO-GODKJENT-RATE"  value="84%"      sub="av alle AI-utdata"      delta="+6pp denne uka" deltaTone="up"   icon="✓" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET · MODELL-BYTTE", text: "Bytt 'Produkt-tekster' fra Sonnet til Haiku — anslått 38% besparelse (kr 1 620/mnd)", sub: "AI har sammenlignet 200 utdata-eksempler — kvalitets-forskjellen er innenfor 2% margin." },
          { tone: "advarsel", label: "ADVARSEL · OVERFORBRUK", text: "Anna Bergersen overskred daglig grense for Sonnet 3 dager på rad",                     sub: "Vurder å heve grense fra 800 til 1 200 kall/dag for redaktør-rollen — eller tildel egen policy." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Policies" subtitle="8 av 12 policies · pipeline-visning" className="col-span-7"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-edit-policies">Rediger →</button>}
        >
          <ul className="divide-y divide-slate-100">
            {policies.map((p, i) => (
              <li
                key={i}
                className="py-3 cursor-pointer hover:bg-slate-50 -mx-3 px-3 rounded transition"
                onClick={() => setValgtPolicy(buildPolicy(p), slugifyPolicy(p.bruksomrade))}
                data-testid={`policy-row-${i}`}
              >
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] tracking-wider text-violet-600 font-mono">BR</span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-100 font-medium">{p.bruksomrade}</span>
                  <span className="text-slate-300 text-xs">→</span>
                  <span className="text-[10px] tracking-wider text-cyan-600 font-mono">MO</span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-cyan-50 text-cyan-700 border border-cyan-100 font-medium">{p.modell}</span>
                  <span className="text-slate-300 text-xs">→</span>
                  <span className="text-[10px] tracking-wider text-slate-500 font-mono">BG</span>
                  {p.begrensninger.map((b, j) => (
                    <span key={j} className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">{b}</span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Forbruk per modell" subtitle="Siste 30 dager" className="col-span-5">
          <Bars data={forbrukData} color={accent.hex} labels={forbrukLabels} height={140} highlight={0} />
          <div className="grid grid-cols-4 gap-2 mt-3 pt-3 border-t border-slate-100 text-center">
            {forbrukNok.map((n, i) => (
              <div key={i}>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider">{forbrukLabels[i]}</div>
                <div className="text-[12px] font-semibold text-slate-800 tabular-nums mt-0.5">{n}</div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 mt-4 pt-4">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-3">Daglig grenseverdi</div>
            <div className="space-y-3">
              {dagligGrenser.map((g, i) => (
                <div key={i} data-testid={`limit-row-${i}`}>
                  <div className="text-[11px] text-slate-700 mb-1 font-medium">{g.modell}</div>
                  <Slider value={g.verdi} max={g.maks} idx={`limit-${i}`} />
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 mt-4 pt-4">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-3">AI-rolle-tilganger</div>
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-slate-500">
                  <th className="text-left font-normal py-1"></th>
                  {aiOmrader.map((o) => (
                    <th key={o} className="font-mono text-[10px] tracking-wider text-center py-1">{o}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {roller.map((r, ri) => (
                  <tr key={r} className="border-t border-slate-100" data-testid={`role-row-${ri}`}>
                    <td className="py-1.5 text-slate-700 font-medium">{r}</td>
                    {tilgangMatrix[ri].map((v, vi) => (
                      <td key={vi} className="text-center py-1.5">
                        {v
                          ? <span className="text-emerald-600 font-semibold">✓</span>
                          : <span className="text-slate-300">—</span>
                        }
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Sikkerhets-regler" subtitle="Globale regler som gjelder for alle AI-kall" className="col-span-12">
          <ul className="divide-y divide-slate-100">
            {sikkerhetsregler.map((s, i) => (
              <li key={i} className="py-3 flex items-start gap-4" data-testid={`security-row-${i}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-800">{s.navn}</span>
                    {s.paa && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">På</span>}
                  </div>
                  <div className="text-[12px] text-slate-500 mt-0.5">{s.beskrivelse}</div>
                </div>
                <Toggle on={s.paa} idx={`security-${i}`} label={s.navn} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </NerveShell>
    {valgtPolicy && <AiPolicyDetaljDrawerOverlay record={valgtPolicy} onClose={() => setValgtPolicy(null)} />}
    </>
  );
}
