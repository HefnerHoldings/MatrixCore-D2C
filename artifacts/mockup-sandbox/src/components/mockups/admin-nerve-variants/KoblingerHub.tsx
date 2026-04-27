import { useMemo, useState } from "react";
import { useSearch } from "wouter";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveNavSelectProvider, NerveShell, StatusPill, koblingerNav, markedNav, useNerveNavSelect } from "./_shell";
import { WebhooksPanel } from "./Webhooks";
import { ApiNoklerPanel } from "./ApiNokler";
import { SyncLoggPanel } from "./SyncLogg";

const accent = ACCENTS.emerald;
const markedAccent = ACCENTS.pink;

const PLATFORM_TITLE: Record<string, { crumb: string; title: string; subtitle: string }> = {
  meta: { crumb: "Meta-kobling", title: "Meta — Facebook & Instagram", subtitle: "Annonse-konto, Pixel og hendelses-API for Meta-plattformene" },
  google: { crumb: "Google-kobling", title: "Google Ads & Analytics", subtitle: "Annonse-konto, GA4-stream og konverterings-import" },
  tiktok: { crumb: "TikTok-kobling", title: "TikTok Ads", subtitle: "Annonse-konto, Pixel og hendelses-API for TikTok" },
};

type KoblingerTab = "oversikt" | "kilder" | "webhooks" | "apinokler" | "synclog";

// Alle interne nav-id-er håndteres som faner i denne hub-en. Webhooks /
// API-nøkler / Sync-logg rendrer de eksisterende panel-komponentene
// EMBEDDED inline i samme NerveShell — ingen redirect til standalone-sider.
// TAB_ALIAS mapper hvert sidebar-id (definert i koblingerNav) til en lokal tab.
// IDs IKKE i TAB_ALIAS (tracking, feil) forwardes til parent navBridge → standalone-sider.
const TAB_ALIAS: Record<string, KoblingerTab> = {
  oversikt: "oversikt",
  butikker: "kilder",
  landings: "kilder",
  kanaler: "kilder",
  import: "kilder",
  webhooks: "webhooks",
  apinokler: "apinokler",
  synclog: "synclog",
};

const koblinger = [
  { id: "royal", name: "Royal Tan AS", platform: "WooCommerce", domain: "royaltan.no", status: "ok", last: "for 12 sek", events: "8 240", color: "#7B57AB" },
  { id: "klarna", name: "Klarna-shop", platform: "Shopify", domain: "klarnashop.royaltan.no", status: "warn", last: "for 4 min", events: "1 850", color: "#95BF47" },
  { id: "vipps", name: "Vipps-landingsside", platform: "Custom (Vite)", domain: "vipps.royaltan.no", status: "ok", last: "for 38 sek", events: "612", color: "#FF5B24" },
  { id: "bronze", name: "Bronze Glow lansering", platform: "Webflow", domain: "bronzeglow.no", status: "ok", last: "for 2 min", events: "2 104", color: "#146EF5" },
  { id: "pop", name: "Pop-up Bergen 2026", platform: "Custom (Next)", domain: "bergen.royaltan.no", status: "ok", last: "for 1 min", events: "84", color: "#0EA5E9" },
  { id: "selvbr", name: "Selvbruning-quiz", platform: "Typeform→Webhook", domain: "quiz.royaltan.no", status: "ok", last: "for 7 min", events: "342", color: "#262627" },
  { id: "shopnordic", name: "Nordic Glow (Test)", platform: "Shopify", domain: "test.nordicglow.dk", status: "syncing", last: "kjører nå", events: "—", color: "#95BF47" },
  { id: "kobby", name: "Klarna B2B Wholesale", platform: "WooCommerce", domain: "b2b.royaltan.no", status: "ok", last: "for 18 min", events: "92", color: "#7B57AB" },
];

const templates = [
  { id: "lansering", name: "Produkt-lansering", desc: "Hero + 3 USP + countdown + bestill", color: "#DB2777" },
  { id: "lead", name: "Lead-fangst", desc: "Quiz → e-post → produktanbefaling", color: "#7C3AED" },
  { id: "kampanje", name: "Kampanje-side", desc: "Tilbud + bundle + sosial proof", color: "#DC2626" },
  { id: "service", name: "Tjeneste-side", desc: "Booking + FAQ + reviews", color: "#0EA5E9" },
];

const wizardSteps = [
  { n: 1, title: "Velg type", desc: "Webflow valgt", state: "done" },
  { n: 2, title: "Autentiser", desc: "OAuth fullført — bronzeglow.no", state: "done" },
  { n: 3, title: "Felt-mapping", desc: "Auto-foreslått · 18 felter", state: "active" },
  { n: 4, title: "Test sync", desc: "Venter på trinn 3", state: "pending" },
  { n: 5, title: "Aktiver", desc: "Aktiveres umiddelbart i alle hubs", state: "pending" },
];

const aiInsights = [
  { tone: "advarsel" as const, label: "ADVARSEL", text: "Klarna-shop webhook svarer langsomt (4.2 sek)", sub: "8 ordre i kø. Sjekk webhook-konfig eller bytt til polling." },
  { tone: "mulighet" as const, label: "MULIGHET", text: "Bronze Glow lansering har 38% høyere konv. enn snittet", sub: "Replikér layout som mal til kommende lanseringer." },
  { tone: "kritisk" as const, label: "OPPMERKSOM", text: "API-nøkkel for Shopify utløper om 6 dager", sub: "Forny nøkkel før 30. april for å unngå avbrudd." },
];

const platformLogos = [
  { name: "WooCommerce", color: "#7B57AB" },
  { name: "Shopify", color: "#95BF47" },
  { name: "Webflow", color: "#146EF5" },
  { name: "Wix", color: "#000000" },
  { name: "Squarespace", color: "#000000" },
  { name: "Magento", color: "#EE672F" },
  { name: "BigCommerce", color: "#121118" },
  { name: "Custom URL", color: "#64748B" },
];

function StateChip({ s }: { s: string }) {
  if (s === "done") return <span className="w-6 h-6 rounded-full bg-emerald-500 text-white grid place-items-center text-xs shadow-sm">✓</span>;
  if (s === "active") return <span className="w-6 h-6 rounded-full bg-amber-500 text-white grid place-items-center text-xs shadow-sm animate-pulse">●</span>;
  return <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-400 grid place-items-center text-xs">○</span>;
}

const TAB_TITLES: Record<KoblingerTab, { crumb: string; title: string; subtitle: string }> = {
  oversikt: { crumb: "Oversikt", title: "Koblinger", subtitle: "Alle kilder, infrastruktur og landingssider — sanntid" },
  kilder: { crumb: "Kilder", title: "Kilder", subtitle: "Butikker, landingssider, CSV-import og domener" },
  webhooks: { crumb: "Webhooks", title: "Webhooks", subtitle: "Sanntids-hendelser fra koblede plattformer — leveringer, latens og feil" },
  apinokler: { crumb: "API-nøkler", title: "API-nøkler", subtitle: "Tilkoblinger, skopes, bruksvolum og rotasjon på tvers av plattformer" },
  synclog: { crumb: "Sync-logg", title: "Sync-logg", subtitle: "Sanntids-events fra alle tilkoblede kilder" },
};

export default function KoblingerHub() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const hubParam = params.get("hub");
  const sourceParam = params.get("source");

  // Marked-modus: KoblingerHub blir innvevd som en plattform-snarvei i marked-hub
  // (meta / google / tiktok). Behold marked-sidemeny + activeHub="marked" så
  // sidemenyen ikke hopper til en annen hub.
  if (hubParam === "marked" && sourceParam && PLATFORM_TITLE[sourceParam]) {
    return <MarkedPlatformView source={sourceParam} />;
  }

  return <KoblingerHubInner />;
}

function MarkedPlatformView({ source }: { source: string }) {
  const titles = PLATFORM_TITLE[source];
  return (
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Marked & vekst", "Plattform-koblinger", titles.crumb]}
      pageTitle={titles.title}
      pageSubtitle={titles.subtitle}
      nav={markedNav(source)}
      accent={markedAccent}
      liveLabel="LIVE"
      headerActions={
        <>
          <button className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider" data-testid={`btn-test-${source}`}>⟳ TEST KOBLING</button>
          <button className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider" style={{ background: markedAccent.hex }} data-testid={`btn-konfig-${source}`}>⚙ KONFIGURER</button>
        </>
      }
    >
      <OversiktPane />
    </NerveShell>
  );
}

function KoblingerHubInner() {
  const [activeTab, setActiveTab] = useState<KoblingerTab>("oversikt");
  const parentNavSelect = useNerveNavSelect();
  const nav = useMemo(
    () => koblingerNav((id: string) => TAB_ALIAS[id] === activeTab),
    [activeTab],
  );

  const handleNavSelect = (id: string, currentHub?: Parameters<NonNullable<typeof parentNavSelect>>[1]) => {
    if (id in TAB_ALIAS) {
      setActiveTab(TAB_ALIAS[id]);
      return;
    }
    parentNavSelect?.(id, currentHub);
  };

  const titles = TAB_TITLES[activeTab];

  return (
    <NerveNavSelectProvider value={handleNavSelect}>
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="KOBLINGER"
      pageCrumbs={["MatrixCore", "Koblinger", titles.crumb]}
      pageTitle={titles.title}
      pageSubtitle={titles.subtitle}
      nav={nav}
      accent={accent}
      liveLabel="ALLE SYNKER"
      headerActions={
        <>
          <button className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider" data-testid="btn-test-syncer">⟳ TEST ALLE SYNCER</button>
          <button className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider" style={{ background: accent.hex }} data-testid="btn-ny-kobling">+ NY KOBLING</button>
        </>
      }
    >
      {activeTab === "oversikt" && <OversiktPane />}
      {activeTab === "kilder" && <KilderPane />}
      {activeTab === "webhooks" && <WebhooksPanel embedded />}
      {activeTab === "apinokler" && <ApiNoklerPanel embedded />}
      {activeTab === "synclog" && <SyncLoggPanel embedded />}
    </NerveShell>
    </NerveNavSelectProvider>
  );
}

function OversiktPane() {
  return (
    <>
      {/* KPI strip */}
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="AKTIVE KOBLINGER" value="8" sub="4 butikker · 4 landingssider" delta="+1 denne uka" deltaTone="up" icon="⊕" />
        <KpiCard accent={accent} label="SYNC-HELSE" value="98%" sub="1 advarsel · 0 feil" delta="oppetid 99.98%" deltaTone="up" icon="✓" />
        <KpiCard accent={accent} label="EVENTS SISTE TIME" value="1 248" sub="alle kilder samlet" delta="+12% vs snitt" deltaTone="up" icon="≡" />
        <KpiCard accent={accent} label="DATAVOLUM 30D" value="48 GB" sub="av 200 GB i plan" delta="kostnad: 240 kr" deltaTone="neutral" icon="⊙" />
      </div>

      <AiInsightRow items={aiInsights} />

      {/* Main grid: connections table + add new */}
      <div className="grid grid-cols-3 gap-4">
        <Card
          title="Aktive koblinger"
          subtitle="8 kilder — alle deler ett produktkatalog og ordre-register"
          className="col-span-2"
          action={<button className={`text-[11px] ${accent.text} font-mono tracking-wider`}>SE LOGG →</button>}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                <tr>
                  <th className="text-left py-2 font-medium">Navn</th>
                  <th className="text-left py-2 font-medium">Plattform</th>
                  <th className="text-left py-2 font-medium">Domene</th>
                  <th className="text-left py-2 font-medium">Status</th>
                  <th className="text-right py-2 font-medium">Sist sync</th>
                  <th className="text-right py-2 font-medium">Events 24t</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {koblinger.map((k) => (
                  <tr key={k.id} className="hover:bg-slate-50 transition">
                    <td className="py-2.5 font-medium text-slate-800">{k.name}</td>
                    <td className="py-2.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px]">
                        <span className="w-2 h-2 rounded-sm" style={{ background: k.color }} />
                        <span className="text-slate-600">{k.platform}</span>
                      </span>
                    </td>
                    <td className="py-2.5 text-[11px] text-slate-500 font-mono">{k.domain}</td>
                    <td className="py-2.5">
                      <StatusPill tone={k.status === "ok" ? "ok" : k.status === "warn" ? "warn" : "info"}>
                        {k.status === "ok" ? "● live" : k.status === "warn" ? "▲ tregt" : "⟳ synker"}
                      </StatusPill>
                    </td>
                    <td className="py-2.5 text-right text-[11px] text-slate-500 font-mono">{k.last}</td>
                    <td className="py-2.5 text-right font-semibold text-slate-800 tabular-nums">{k.events}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Legg til ny" subtitle="To veier — begge tar ~3 min">
            <div className="space-y-2.5">
              <button
                className="w-full p-3 rounded-md text-left text-white relative overflow-hidden group"
                style={{ background: `linear-gradient(135deg, ${accent.hex} 0%, #047857 100%)`, boxShadow: `0 4px 14px -4px ${accent.hex}aa` }}
              >
                <div className="text-[10px] tracking-[0.2em] uppercase font-mono opacity-90">VEI A</div>
                <div className="text-base font-semibold mt-0.5">+ Koble eksisterende butikk</div>
                <div className="text-[11px] opacity-90 mt-0.5">Woo · Shopify · Webflow · Custom URL</div>
              </button>
              <button
                className="w-full p-3 rounded-md text-left text-white relative overflow-hidden group"
                style={{ background: "linear-gradient(135deg, #7C3AED 0%, #5B21B6 100%)", boxShadow: "0 4px 14px -4px #7C3AEDaa" }}
              >
                <div className="text-[10px] tracking-[0.2em] uppercase font-mono opacity-90">VEI B</div>
                <div className="text-base font-semibold mt-0.5">+ Bygg ny landingsside</div>
                <div className="text-[11px] opacity-90 mt-0.5">Velg mal · AI fyller innhold · publiser</div>
              </button>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100">
              <div className="text-[10px] tracking-[0.2em] uppercase text-slate-400 font-mono mb-2">Maler</div>
              <div className="grid grid-cols-2 gap-2">
                {templates.map((t) => (
                  <button key={t.id} className="text-left p-2 rounded border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition">
                    <div className="w-1.5 h-1.5 rounded-full mb-1" style={{ background: t.color }} />
                    <div className="text-[12px] font-semibold text-slate-800 leading-tight">{t.name}</div>
                    <div className="text-[10px] text-slate-500 leading-tight mt-0.5">{t.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Wizard preview */}
      <Card
        title="Pågående: Bronze Glow lansering"
        subtitle="Webflow → bronzeglow.no · Trinn 3 av 5"
        action={<button className={`text-[11px] ${accent.text} font-mono tracking-wider`}>FORTSETT VEIVISER →</button>}
      >
        <div className="relative">
          {/* Progress line */}
          <div aria-hidden className="absolute top-3 left-3 right-3 h-px bg-slate-200" />
          <div aria-hidden className="absolute top-3 left-3 h-px bg-emerald-500" style={{ width: "calc(50% - 12px)", boxShadow: "0 0 6px #10b981" }} />
          <div className="relative grid grid-cols-5 gap-2">
            {wizardSteps.map((s) => (
              <div key={s.n} className="flex flex-col items-center text-center">
                <StateChip s={s.state} />
                <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-400 mt-2">TRINN {s.n}</div>
                <div className={`text-sm font-semibold mt-0.5 ${s.state === "active" ? "text-amber-700" : s.state === "done" ? "text-slate-800" : "text-slate-400"}`}>
                  {s.title}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 leading-tight px-2">{s.desc}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-3 gap-4 text-[12px]">
          <div>
            <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-400">Auto-mapping har funnet</div>
            <div className="font-semibold text-slate-800 mt-0.5">18 felter · 14 sikre · 4 forslag</div>
          </div>
          <div>
            <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-400">Synkroniserer</div>
            <div className="font-semibold text-slate-800 mt-0.5">Produkter · Ordre · Kunder · Events</div>
          </div>
          <div>
            <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-400">Klar i</div>
            <div className="font-semibold text-emerald-700 mt-0.5">~ 90 sekunder</div>
          </div>
        </div>
      </Card>

      {/* Supported platforms */}
      <Card title="Støttede plattformer" subtitle="Klar-til-bruk integrasjoner — flere på vei">
        <div className="grid grid-cols-8 gap-3">
          {platformLogos.map((p) => (
            <div key={p.name} className="flex flex-col items-center text-center p-3 rounded-md border border-slate-200 hover:border-slate-300 hover:shadow-sm transition cursor-pointer">
              <div className="w-10 h-10 rounded-md grid place-items-center text-white font-bold text-sm" style={{ background: p.color }}>
                {p.name.slice(0, 1)}
              </div>
              <div className="text-[11px] text-slate-700 mt-2 font-medium">{p.name}</div>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

function KilderPane() {
  return (
    <>
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="BUTIKKER" value="4" sub="WooCommerce · Shopify · Custom" delta="alle aktive" deltaTone="up" icon="$" />
        <KpiCard accent={accent} label="LANDINGSSIDER" value="4" sub="Webflow · Custom · Pop-up" delta="+1 denne uka" deltaTone="up" icon="▦" />
        <KpiCard accent={accent} label="DOMENER" value="6" sub="alle SSL-aktive" delta="0 utløper <30d" deltaTone="up" icon="◎" />
        <KpiCard accent={accent} label="CSV-IMPORT" value="2" sub="planlagt: 1 t · 6 t" delta="siste: vellykket" deltaTone="up" icon="→" />
      </div>

      <Card title="Alle kilder" subtitle="Butikker og landingssider — én katalog, én ordre-kø">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">Navn</th>
                <th className="text-left py-2 font-medium">Type</th>
                <th className="text-left py-2 font-medium">Plattform</th>
                <th className="text-left py-2 font-medium">Domene</th>
                <th className="text-left py-2 font-medium">Status</th>
                <th className="text-right py-2 font-medium">Sist sync</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {koblinger.map((k, i) => (
                <tr key={k.id} className="hover:bg-slate-50 transition" data-testid={`row-kilde-${i}`}>
                  <td className="py-2.5 font-medium text-slate-800">{k.name}</td>
                  <td className="py-2.5 text-[11px] text-slate-600">{i % 2 === 0 ? "Butikk" : "Landingsside"}</td>
                  <td className="py-2.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px]">
                      <span className="w-2 h-2 rounded-sm" style={{ background: k.color }} />
                      <span className="text-slate-600">{k.platform}</span>
                    </span>
                  </td>
                  <td className="py-2.5 text-[11px] text-slate-500 font-mono">{k.domain}</td>
                  <td className="py-2.5">
                    <StatusPill tone={k.status === "ok" ? "ok" : k.status === "warn" ? "warn" : "info"}>
                      {k.status === "ok" ? "● live" : k.status === "warn" ? "▲ tregt" : "⟳ synker"}
                    </StatusPill>
                  </td>
                  <td className="py-2.5 text-right text-[11px] text-slate-500 font-mono">{k.last}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Maler for ny landingsside" subtitle="Velg mal og la AI fylle innholdet">
        <div className="grid grid-cols-4 gap-3">
          {templates.map((t) => (
            <button key={t.id} className="text-left p-3 rounded border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition" data-testid={`btn-mal-${t.id}`}>
              <div className="w-2 h-2 rounded-full mb-2" style={{ background: t.color }} />
              <div className="text-[13px] font-semibold text-slate-800">{t.name}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{t.desc}</div>
            </button>
          ))}
        </div>
      </Card>
    </>
  );
}

