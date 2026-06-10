import { NerveShell, AiInsightRow, Card, KpiCard, ACCENTS } from "../shared/_shell";
import { HubTabs, AI_SENTER_HUB_TABS } from "../shared/HubTabs";
import { useHubFromQuery, navForHub, type HubName } from "../shared/useHubContext";
import { ErrorBanner, LoadingPanel, MockDataDisclaimer, describeError } from "../shared/_states";
import { useChatStats } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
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

const quickPrompts = [
  "Vis topp-5 produkter siste 7 dager",
  "Hvilke annonser bør pauses i dag?",
  "Generer ukesrapport til styret",
  "Finn kunder som ikke har kjøpt på 60 dager",
  "Hvor mye CO2 har vi spart med samleforsendelser?",
];

const tools = [
  { name: "Hent ordre", desc: "Lese ordre fra koblede kanaler" },
  { name: "Generer artikkel", desc: "Trigge AI-flow i Innholds-studio" },
  { name: "Opprett kampanje", desc: "Bygg + lansér kampanje" },
  { name: "Pauser annonse", desc: "Stoppe lav-presterende creatives" },
];

const num = (v: string | number | null | undefined): number => {
  if (v === null || v === undefined) return 0;
  if (typeof v === "number") return v;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

export default function AiAssistent() {
  const hub = useHubFromQuery() ?? "matrixcore";
  const accent = ACCENTS[HUB_ACCENT[hub]];
  const stats = useChatStats();
  const s = stats.data?.stats;

  const totalChats = num(s?.total_chats);
  const engaged = num(s?.engaged_chats);
  const converted = num(s?.converted_chats);
  const checkout = num(s?.checkout_chats);
  const avgMessages = s?.avg_messages != null ? num(s.avg_messages) : null;
  const conversionRate = totalChats > 0 ? Math.round((converted / totalChats) * 1000) / 10 : 0;
  const engagementRate = totalChats > 0 ? Math.round((engaged / totalChats) * 1000) / 10 : 0;

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  if (s) {
    if (engagementRate < 30 && totalChats > 0) {
      aiInsights.push({
        tone: "advarsel",
        label: "LAV ENGASJEMENT",
        text: `Bare ${engagementRate}% av samtalene engasjerer brukeren`,
        sub: "Vurder enklere åpnings-spørsmål eller bedre forventnings-styring.",
      });
    }
    if (conversionRate > 0) {
      aiInsights.push({
        tone: "mulighet",
        label: "KONVERTERING",
        text: `${conversionRate}% av samtaler konverterer til ordre`,
        sub: `${converted} av ${totalChats} samtaler · ${checkout} fortsatte til kasse.`,
      });
    }
    if (avgMessages != null && avgMessages > 0) {
      aiInsights.push({
        tone: "mulighet",
        label: "DIALOG-LENGDE",
        text: `Snitt ${avgMessages.toFixed(1)} meldinger per samtale`,
        sub: "Optimalisér prompts hvis dialoger blir for lange uten verdi.",
      });
    }
  }

  return (
    <NerveShell
      activeHub={hub}
      brand="Ditt Produkt"
      productName={hub === "matrixcore" ? "MATRIXCORE" : "MATRIX"}
      pageCrumbs={[HUB_CRUMB[hub], "AI-assistent"]}
      pageTitle="AI-assistent"
      pageSubtitle={"Spør om hva som helst — assistenten har tilgang til hubs-data"}
      nav={navForHub(hub, "ai")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-clear-conversation">{"↻ Tøm samtale"}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-conversation">+ Ny samtale</button>
        </>
      }
    >
      <HubTabs activeId="ai" tabs={AI_SENTER_HUB_TABS} />
      {stats.error && (
        <ErrorBanner
          title="Kunne ikke hente AI-statistikk"
          detail={describeError(stats.error)}
          onRetry={() => stats.refetch()}
        />
      )}

      <div>
        <div className="text-[22px] font-semibold text-slate-900">AI-assistent</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {stats.isLoading
            ? "Laster statistikk …"
            : s
            ? `${totalChats} samtaler totalt · ${conversionRate}% konvertering`
            : "Ingen statistikk tilgjengelig"}
        </div>
      </div>

      {stats.isLoading && <LoadingPanel label={"Laster AI-statistikk …"} />}

      {!stats.isLoading && (
        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label="SAMTALER" value={String(totalChats)} sub="totalt" icon="◇" />
          <KpiCard accent={accent} label="ENGASJERTE" value={`${engagementRate}%`} sub={`${engaged} av ${totalChats}`} icon="◐" />
          <KpiCard accent={accent} label="KONVERTERTE" value={String(converted)} sub={`${conversionRate}% rate`} deltaTone="up" icon="✓" />
          <KpiCard accent={accent} label="SNITT MELDINGER" value={avgMessages != null ? avgMessages.toFixed(1) : "—"} sub="per samtale" icon="≡" />
        </div>
      )}

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <MockDataDisclaimer accent={accent}>
        {"Samtale-trådene under er eksempel-innhold. Statistikken over (samtaler, engasjement, konvertering) hentes fra ekte chat-data."}
      </MockDataDisclaimer>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-8 rounded-lg border border-slate-200 bg-gradient-to-br from-cyan-50 to-white p-6">
          <div className="text-[20px] font-semibold text-slate-900">{"Hva vil du spørre om?"}</div>
          <div className="text-[12px] text-slate-500 mt-0.5">{"Velg et forslag — eller skriv ditt eget under"}</div>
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
              placeholder={"Spør om hva som helst — Ctrl K"}
              className="flex-1 text-sm bg-transparent outline-none placeholder:text-slate-400 px-2"
              data-testid="input-ask"
              aria-label={"Spør AI-assistenten"}
            />
            <span className="text-[10px] font-mono text-slate-400 border border-slate-200 rounded px-1.5 py-0.5">Ctrl K</span>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-send-prompt">Send →</button>
          </div>
        </div>

        <Card title={"Hurtig-spørsmål"} subtitle={"Klikk for å sende"} className="col-span-4">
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

        <Card title={"Verktøy AI har"} subtitle="Tilgjengelige handlinger" className="col-span-12">
          <ul className="grid grid-cols-2 gap-3">
            {tools.map((t, i) => (
              <li key={i} className="flex items-start gap-2.5 border border-slate-100 rounded-md p-3" data-testid={`tool-${i}`}>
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
    </NerveShell>
  );
}
