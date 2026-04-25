import { NerveShell, AiInsightRow, Card, ACCENTS, NavSection } from "./_shell";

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
    { id: "ai", label: "AI-assistent", icon: <span>◇</span>, active: true },
    { id: "rapport", label: "Rapport-bygger", icon: <span>≡</span> },
    { id: "auto", label: "Automatiseringer", icon: <span>↻</span>, badge: "12" },
  ]},
  { label: "ADMIN", items: [
    { id: "team", label: "Team & roller", icon: <span>◉</span> },
    { id: "innst", label: "Innstillinger", icon: <span>⚙</span> },
  ]},
];

type Msg = {
  who: "user" | "ai";
  text: string;
  citation?: { label: string; href: string };
  meta?: string;
};

const conversation: Msg[] = [
  {
    who: "user",
    text: "Hva er status på Sommer-2026-kampanjen i dag?",
    meta: "Marius Olsen · salgssjef",
  },
  {
    who: "ai",
    text: "Sommer-2026-kampanjen ligger 18% over mål i dag. ROAS er 5.8x og du har brukt kr 14 820 av kr 16 000 dagsbudsjett. Tre annonser drar mest — særlig «Bronze Glow Carousel» med 12.4% CTR.",
    citation: { label: "Kampanje Sommer-2026", href: "#" },
  },
  {
    who: "user",
    text: "Pause den dårligste annonsen og øk budsjett på den beste med 30%.",
    meta: "Marius Olsen · salgssjef",
  },
  {
    who: "ai",
    text: "Klart. «After-Sun Static Image» har 0.8% CTR og kr 1 240 brukt uten konvertering — pauser den nå. Øker «Bronze Glow Carousel» fra kr 4 800 til kr 6 240 daglig. Vil du at jeg lager en kort oppsummering til teamet?",
    citation: { label: "Annonse #A-2241", href: "#" },
  },
  {
    who: "user",
    text: "Ja, og send den til markedsteamet på Slack.",
    meta: "Marius Olsen · salgssjef",
  },
  {
    who: "ai",
    text: "Sendt til #marked-daglig på Slack. Sammendrag: pauset 1 annonse, økt budsjett på topp-creative med 30%, estimert ekstra omsetning kr 2 800 i dag. Skal jeg sette opp et A/B-test mot to nye carousel-varianter Innholds-studio har klare?",
    citation: { label: "Ordre #4892", href: "#" },
  },
];

const quickPrompts = [
  "Vis topp-5 produkter siste 7 dager",
  "Hvilke annonser bør pauses i dag?",
  "Generer ukesrapport til styret",
  "Finn kunder som ikke har kjøpt på 60 dager",
  "Hvor mye CO2 har vi spart med samleforsendelser?",
];

const tools = [
  { name: "Hent ordre", desc: "Lese ordre fra Shopify + Woo" },
  { name: "Generer artikkel", desc: "Trigge AI-flow i Innholds-studio" },
  { name: "Opprett kampanje", desc: "Bygg + lansér på Meta / Google" },
  { name: "Pauser annonse", desc: "Stoppe lav-presterende creatives" },
];

export default function AiAssistent() {
  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "AI-assistent"]}
      pageTitle="AI-assistent"
      pageSubtitle="Spør om hva som helst — assistenten har tilgang til alle 4 hubs"
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-clear-conversation">↻ Tøm samtale</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-conversation">+ Ny samtale</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Aktiv samtale</div>
        <div className="text-sm text-slate-500 mt-0.5">Modell: GPT-5 · kontekst: Markedsføring-hub · royal-tan.no · siste 7 dager</div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-8 rounded-lg border border-slate-200 bg-gradient-to-br from-cyan-50 to-white p-6">
          <div className="text-[20px] font-semibold text-slate-900">Hva vil du spørre om?</div>
          <div className="text-[12px] text-slate-500 mt-0.5">Velg et forslag — eller skriv ditt eget under</div>
          <div className="grid grid-cols-3 gap-2 mt-4">
            {[
              "Hvorfor falt salget i går?",
              "Lag en sommer-bronze kampanje",
              "Vis konkurrent-bevegelse i SEO siste uke",
              "Hvilke kunder bør jeg vinne tilbake?",
              "Oppsummer alle varsler fra i dag",
              "Generer artikkel-utkast om vinter-tan",
            ].map((p, i) => (
              <button
                key={i}
                className="text-left text-[12px] px-3 py-2.5 rounded-md border border-slate-200 bg-white hover:border-cyan-300 hover:bg-cyan-50 transition text-slate-700"
                data-testid={`chip-prompt-${i}`}
              >
                {p}
              </button>
            ))}
          </div>
          <div className="mt-5 bg-white border border-slate-200 rounded-lg p-2 flex items-center gap-2">
            <input
              type="text"
              placeholder="Spør om hva som helst — Ctrl K"
              className="flex-1 text-sm bg-transparent outline-none placeholder:text-slate-400 px-2"
              data-testid="input-ask"
            />
            <span className="text-[10px] font-mono text-slate-400 border border-slate-200 rounded px-1.5 py-0.5">Ctrl K</span>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-send-prompt">Send →</button>
          </div>
        </div>

        <Card title="Siste samtaler" subtitle="5 nyeste" className="col-span-4"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-conversations">Vis alle →</button>}
        >
          <ul className="divide-y divide-slate-100 -my-2">
            {[
              { title: "Sommer-2026 status",        snippet: "Kampanjen ligger 18 % over mål …",        time: "for 12 min" },
              { title: "Pause dårligste annonse",   snippet: "After-Sun Static pauset · Bronze +30 %",  time: "for 38 min" },
              { title: "Topp-5 produkter (7 d)",    snippet: "Bronze Glow Drops leder med 412 ordre",   time: "for 2 t" },
              { title: "Kunder å vinne tilbake",    snippet: "184 kunder uten kjøp på 60 dager",        time: "i går 15:24" },
              { title: "Ukesrapport til styret",    snippet: "PDF generert · sendt til 4 mottakere",    time: "i går 09:12" },
            ].map((c, i) => (
              <li key={i} className="py-2.5 cursor-pointer hover:bg-slate-50 -mx-2 px-2 rounded" data-testid={`conv-${i}`}>
                <div className="text-sm font-medium text-slate-800 truncate">{c.title}</div>
                <div className="text-[11px] text-slate-500 truncate">{c.snippet}</div>
                <div className="text-[10px] text-slate-400 mt-0.5 font-mono">{c.time}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <AiInsightRow
        items={[
          { tone: "advarsel", label: "BRUK-TOPP", text: "AI-bruken er +38 % høyere enn snittet i dag", sub: "Markedsføring-hub står for 62 % av samtalene — vurder caching av repeterte spørsmål." },
          { tone: "mulighet", label: "KOSTNADS-BESPARELSE", text: "Bytt 14 av 28 samtaler fra GPT-5 til Claude Haiku — spar 42 % på AI-kostnad", sub: "Korte oppslags-spørsmål egner seg for billigere modell uten kvalitets-tap." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Samtale" subtitle="med MATRIX AI · pågår" className="col-span-8">
          <div className="space-y-4">
            {conversation.map((m, i) => (
              <div key={i} className={`flex ${m.who === "user" ? "justify-end" : "justify-start"}`} data-testid={`message-${m.who}-${i}`}>
                <div className={`max-w-[78%] ${m.who === "user" ? "bg-slate-100 text-slate-800" : "bg-cyan-50 text-slate-800 border border-cyan-100"} rounded-lg px-4 py-3`}>
                  {m.who === "ai" && (
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className={`w-5 h-5 rounded grid place-items-center text-[10px] text-white ${accent.bg}`}>◇</span>
                      <span className={`text-[10px] font-mono tracking-wider uppercase ${accent.text}`}>MATRIX AI</span>
                    </div>
                  )}
                  {m.who === "user" && m.meta && (
                    <div className="text-[10px] text-slate-500 mb-1.5">{m.meta}</div>
                  )}
                  <div className="text-sm leading-relaxed">{m.text}</div>
                  {m.citation && (
                    <a href={m.citation.href} className={`inline-flex items-center gap-1 mt-2 text-[11px] px-2 py-0.5 rounded-full bg-white border border-cyan-200 ${accent.text} hover:bg-cyan-50`} data-testid={`citation-${i}`}>
                      <span>◈</span>
                      <span>{m.citation.label}</span>
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 border border-slate-200 rounded-lg p-3 flex gap-2 items-center" data-testid="input-bar">
            <input
              type="text"
              placeholder="Spør om hva som helst…"
              className="flex-1 text-sm bg-transparent outline-none placeholder:text-slate-400"
              data-testid="input-prompt"
            />
            <button className="text-[11px] text-slate-500 px-2 py-1 rounded hover:bg-slate-50" data-testid="btn-attach">◧ Vedlegg</button>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-send">Send →</button>
          </div>
        </Card>

        <div className="col-span-4 space-y-4">
          <Card title="Kontekst" subtitle="Hva AI-en ser nå">
            <div className="flex flex-wrap gap-1.5">
              {[
                "Aktiv hub: Markedsføring",
                "Eiendom: royal-tan.no",
                "Periode: siste 7 dager",
                "Modell: GPT-5",
              ].map((c, i) => (
                <span key={i} className={`text-[11px] px-2 py-1 rounded-full ${accent.soft} ${accent.text}`} data-testid={`context-chip-${i}`}>{c}</span>
              ))}
            </div>
          </Card>

          <Card title="Hurtig-spørsmål" subtitle="Klikk for å sende">
            <div className="space-y-1.5">
              {quickPrompts.map((p, i) => (
                <button
                  key={i}
                  className="w-full text-left text-[12px] px-3 py-2 rounded-md border border-slate-200 hover:border-cyan-300 hover:bg-cyan-50 transition text-slate-700"
                  data-testid={`quick-prompt-${i}`}
                >
                  {p}
                </button>
              ))}
            </div>
          </Card>

          <Card title="Verktøy AI har" subtitle="Tilgjengelige handlinger">
            <ul className="space-y-2.5">
              {tools.map((t, i) => (
                <li key={i} className="flex items-start gap-2.5" data-testid={`tool-${i}`}>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800">{t.name}</div>
                    <div className="text-[11px] text-slate-500">{t.desc}</div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}
