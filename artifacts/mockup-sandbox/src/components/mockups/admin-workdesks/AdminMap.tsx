import {
  LayoutDashboard, ShoppingBag, FileText, Megaphone, BarChart3, Settings,
  ChevronRight, Sparkles, ArrowRight, Users, Search, Zap, Bot,
} from "lucide-react";

const GOLD = "#D4AF37";

type Tool = { name: string; new?: boolean };
type Workdesk = {
  id: string;
  num: string;
  title: string;
  user: string;
  rhythm: string;
  primaryAction: string;
  ai: string;
  icon: React.ElementType;
  accent: string;
  tools: Tool[];
};

const WORKDESKS: Workdesk[] = [
  {
    id: "command",
    num: "01",
    title: "Kommandobro",
    user: "Eier / leder",
    rhythm: "Daglig · 5–10 min",
    primaryAction: "Se dagens fokus",
    ai: "AI-Puls — toppforslag",
    icon: LayoutDashboard,
    accent: "#1c1917",
    tools: [
      { name: "Salgs-pulsen" },
      { name: "AI-puls (insights)" },
      { name: "Drift-stripe" },
      { name: "Tiltak-køen" },
    ],
  },
  {
    id: "sales",
    num: "02",
    title: "Salg & Kunder",
    user: "Salgsansvarlig",
    rhythm: "Time · 30 min sesjoner",
    primaryAction: "Behandle nye ordre",
    ai: "AI-Salgsleder",
    icon: ShoppingBag,
    accent: "#0f766e",
    tools: [
      { name: "Ordre-strøm" },
      { name: "Kunde-360" },
      { name: "RFM-segmenter" },
      { name: "Svindel-deteksjon" },
      { name: "UTM/attribusjon" },
      { name: "Refusjoner" },
    ],
  },
  {
    id: "content",
    num: "03",
    title: "Innhold & SEO",
    user: "Innholdsansvarlig",
    rhythm: "Uke · 1–2 t bolker",
    primaryAction: "Lag ny artikkel",
    ai: "AI-Redaktør",
    icon: FileText,
    accent: "#7c3aed",
    tools: [
      { name: "Artikkel-bibliotek" },
      { name: "Topic clusters" },
      { name: "Søkeord-radar" },
      { name: "SEO/LLM-revisjon" },
      { name: "Innholds-kalender" },
      { name: "Anmeldelser" },
      { name: "Autopilot-pipeline", new: true },
    ],
  },
  {
    id: "marketing",
    num: "04",
    title: "Markedsføring",
    user: "Markedsfører",
    rhythm: "Daglig · sanntids-justeringer",
    primaryAction: "Ny kampanje",
    ai: "AI-Strateg",
    icon: Megaphone,
    accent: "#dc2626",
    tools: [
      { name: "Kampanje-portefølje" },
      { name: "Kreativt verksted" },
      { name: "A/B-testing" },
      { name: "Målgruppe-bibliotek" },
      { name: "Annonse-plattformer" },
      { name: "Budsjett-styring" },
      { name: "Partnere/affiliate" },
    ],
  },
  {
    id: "insights",
    num: "05",
    title: "Innsikt",
    user: "Analytiker",
    rhythm: "Ad hoc · spørsmål-drevet",
    primaryAction: "Still et spørsmål",
    ai: "AI-Analytiker",
    icon: BarChart3,
    accent: "#2563eb",
    tools: [
      { name: "Trafikk-rapporter" },
      { name: "Innholds-ytelse" },
      { name: "SEO-rapporter" },
      { name: "LLM-synlighet" },
      { name: "Trakt-analyse" },
      { name: "Rapport-bygger" },
      { name: "Naturlig spørsmål", new: true },
    ],
  },
  {
    id: "ops",
    num: "06",
    title: "Drift",
    user: "Driftsansvarlig",
    rhythm: "Sanntid · varsel-drevet",
    primaryAction: "Sjekk varsler",
    ai: "AI-Driftsleder",
    icon: Settings,
    accent: "#ea580c",
    tools: [
      { name: "WooCommerce-synk" },
      { name: "Integrasjoner" },
      { name: "Bruker-tilgang" },
      { name: "E-postmaler" },
      { name: "URL Builder" },
      { name: "Audit-logg" },
      { name: "Synk-feilrate", new: true },
    ],
  },
];

const SHARED_BLOCKS = [
  "WorkdeskShell", "KPIStripe", "ActionQueue", "AIAssistantPanel",
  "DataTable", "DetailDrawer", "MiniGraph", "PeriodSelector",
];

export function AdminMap() {
  return (
    <div className="min-h-screen bg-stone-100" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      {/* HEADER */}
      <header className="bg-stone-900 text-stone-100 border-b border-stone-800">
        <div className="px-8 py-6">
          <div className="flex items-center gap-3 mb-1">
            <div className="w-7 h-7 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
              <span className="text-stone-900 text-xs font-bold">RT</span>
            </div>
            <span className="text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: GOLD }}>
              Admin-arkitektur 2.0
            </span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight mb-2">Workdesk-konseptet</h1>
          <p className="text-sm text-stone-400 max-w-3xl leading-relaxed">
            Seks fokuserte arbeidsbenker — én for hver brukertype og rytme. Hver workdesk samler verktøyene
            som hører til oppgaven, har sin egen AI-assistent, og er bygget av gjenbrukbare blokker som kan
            remixes for nye landingssider.
          </p>
        </div>
      </header>

      {/* THE SIX */}
      <div className="p-8">
        <div className="grid grid-cols-3 gap-4 mb-8">
          {WORKDESKS.map((w) => {
            const Icon = w.icon;
            return (
              <a
                key={w.id}
                href="#"
                className="group bg-white border border-stone-200 hover:border-stone-400 transition-colors flex flex-col"
              >
                {/* Header */}
                <div className="px-5 py-4 border-b border-stone-100 flex items-start gap-3">
                  <div
                    className="w-10 h-10 flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: w.accent }}
                  >
                    <Icon className="w-5 h-5 text-white" strokeWidth={1.5} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-[10px] font-mono text-stone-400 tabular-nums">{w.num}</span>
                      <h3 className="text-base font-semibold text-stone-900">{w.title}</h3>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
                      <Users className="w-3 h-3" />
                      <span>{w.user}</span>
                      <span className="text-stone-300">·</span>
                      <span>{w.rhythm}</span>
                    </div>
                  </div>
                </div>

                {/* Primary action */}
                <div className="px-5 py-3 bg-stone-50 border-b border-stone-100 flex items-center justify-between">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-stone-400 font-medium">Primær handling</div>
                    <div className="text-[12px] text-stone-900 font-medium mt-0.5">{w.primaryAction}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-stone-400 group-hover:text-stone-900 transition-colors" />
                </div>

                {/* AI */}
                <div className="px-5 py-2.5 border-b border-stone-100 flex items-center gap-2">
                  <Bot className="w-3.5 h-3.5" style={{ color: w.accent }} strokeWidth={1.5} />
                  <span className="text-[11px] text-stone-700 font-medium">{w.ai}</span>
                  <Sparkles className="w-3 h-3 text-amber-500 ml-auto" />
                </div>

                {/* Tools */}
                <div className="px-5 py-3 flex-1">
                  <div className="text-[10px] uppercase tracking-wider text-stone-400 font-medium mb-2">
                    Verktøy ({w.tools.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {w.tools.map((t) => (
                      <span
                        key={t.name}
                        className={`text-[10px] px-1.5 py-0.5 ${
                          t.new
                            ? "bg-amber-100 text-amber-900 border border-amber-200"
                            : "bg-stone-100 text-stone-700"
                        }`}
                      >
                        {t.name}
                        {t.new && " ·"}
                        {t.new && <span className="ml-0.5 text-[9px] uppercase tracking-wider">ny</span>}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Footer */}
                <div className="px-5 py-2 bg-stone-50 border-t border-stone-100 flex items-center justify-between text-[10px] text-stone-500">
                  <span>3-lags struktur · Pulse → Innsikt → Tiltak</span>
                  <ChevronRight className="w-3 h-3" />
                </div>
              </a>
            );
          })}
        </div>

        {/* SHARED BUILDING BLOCKS */}
        <div className="bg-white border border-stone-200">
          <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-stone-700" strokeWidth={1.5} />
                <h3 className="text-sm font-semibold text-stone-900">Felles byggeblokker</h3>
                <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 text-amber-900 uppercase tracking-wider font-medium">
                  Pakke-vennlig
                </span>
              </div>
              <p className="text-[11px] text-stone-500 mt-0.5">
                Alle workdesks bygges av samme komponenter — en ny landingsside får hele admin-pakken ved å
                sette opp datakildene. Layouten er allerede bygget.
              </p>
            </div>
            <a href="#" className="text-[11px] text-stone-600 hover:text-stone-900 flex items-center gap-1 font-medium">
              Se komponentbibliotek <ChevronRight className="w-3 h-3" />
            </a>
          </div>
          <div className="p-4 grid grid-cols-4 gap-2">
            {SHARED_BLOCKS.map((b) => (
              <div
                key={b}
                className="bg-stone-50 border border-stone-200 px-3 py-2.5 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                <div className="text-[12px] font-mono text-stone-900 font-medium">{b}</div>
                <div className="text-[10px] text-stone-500 mt-0.5">Brukes i 6/6 workdesks</div>
              </div>
            ))}
          </div>
        </div>

        {/* PRINCIPLES STRIP */}
        <div className="mt-6 grid grid-cols-5 gap-3">
          {[
            { t: "Én primær handling", d: "Hver workdesk har én CTA" },
            { t: "Kontekstuelle verktøy", d: "Inne i kortet, ikke som tabs" },
            { t: "Tre lag", d: "Pulse → Innsikt → Tiltak" },
            { t: "AI-samarbeid", d: "Domene-spesifikk assistent" },
            { t: "Gjenbrukbar pakke", d: "Remixes for ny landingsside" },
          ].map((p, i) => (
            <div key={i} className="bg-white border-l-2 border-l-stone-900 px-3 py-2.5">
              <div className="text-[11px] font-semibold text-stone-900">{p.t}</div>
              <div className="text-[10px] text-stone-500 mt-0.5">{p.d}</div>
            </div>
          ))}
        </div>

        {/* DOWN ARROW HINT */}
        <div className="mt-8 text-center">
          <div className="inline-flex items-center gap-2 text-[11px] text-stone-500 bg-white border border-stone-200 px-4 py-2">
            <Search className="w-3 h-3" />
            <span>Under: tre konkrete layout-varianter for <strong className="text-stone-900">Markedsføring-workdesken</strong></span>
            <ChevronRight className="w-3 h-3" />
          </div>
        </div>
      </div>
    </div>
  );
}
