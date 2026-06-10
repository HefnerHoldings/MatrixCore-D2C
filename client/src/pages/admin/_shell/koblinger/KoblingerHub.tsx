import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveNavSelectProvider, NerveShell, StatusPill, markedNav, useNerveNavSelect } from "../shared/_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import { WebhooksPanel } from "./Webhooks";
import { ApiNoklerPanel } from "./ApiNokler";
import { SyncLoggPanel } from "./SyncLogg";
import { PspHendelserPanel } from "./PspHendelser";
import { WooConnectionPanel } from "@/components/admin/WooConnectionPanel";
import { WooBackfillCard } from "./WooBackfillCard";
import FrontProvisioningWizard from "../matrixcore/FrontProvisioningWizard";
import { NyKoblingDialog, TestAlleDialog } from "./KoblingerActions";
import {
  AdminSiteRow,
  adminModulesApi,
  CampaignPageRow,
  formatRelative,
  MarketingConnectionRow,
  SidebarHubKey,
  SourceHealthSummaryRow,
  SourceHealthTestResult,
  useAdminSites,
  useAdminWebhooks,
  useCampaignPages,
  useIntegrationsStats,
  useMarketingConnections,
  useSidebarCounts,
  useSourceHealthSummary,
} from "@/hooks/useAdminApi";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.emerald;
const markedAccent = ACCENTS.pink;

const PLATFORM_TITLE: Record<string, { crumb: string; title: string; subtitle: string }> = {
  meta: { crumb: "Meta-kobling", title: "Meta — Facebook & Instagram", subtitle: "Annonse-konto, Pixel og hendelses-API for Meta-plattformene" },
  google: { crumb: "Google-kobling", title: "Google Ads & Analytics", subtitle: "Annonse-konto, GA4-stream og konverterings-import" },
  tiktok: { crumb: "TikTok-kobling", title: "TikTok Ads", subtitle: "Annonse-konto, Pixel og hendelses-API for TikTok" },
};

// Task #705 — Hub-en eksponerer ni URL-slugger som klikkbare faner inne på
// selve siden. Tidligere lå hver av disse som en separat sidebar-rad selv om
// de pekte til samme komponent. Nå ruller sidebar-en dem opp i én "Oversikt"-
// lenke, og fanene styrer hvilken pane som vises.
type KoblingerSlug =
  | "oversikt"
  | "butikker"
  | "landings"
  | "kanaler"
  | "import"
  | "webhooks"
  | "apinokler"
  | "synclog"
  | "koblinger-helse-feil"
  | "psp-hendelser";

type KoblingerPane = "oversikt" | "kilder" | "webhooks" | "apinokler" | "synclog" | "psp-hendelser";

const SLUG_PANE: Record<KoblingerSlug, KoblingerPane> = {
  oversikt: "oversikt",
  butikker: "kilder",
  landings: "kilder",
  kanaler: "kilder",
  import: "kilder",
  webhooks: "webhooks",
  apinokler: "apinokler",
  synclog: "synclog",
  "koblinger-helse-feil": "oversikt",
  "psp-hendelser": "psp-hendelser",
};

const SLUG_ORDER: readonly KoblingerSlug[] = [
  "oversikt",
  "butikker",
  "landings",
  "kanaler",
  "import",
  "webhooks",
  "psp-hendelser",
  "apinokler",
  "synclog",
  "koblinger-helse-feil",
];

const SLUG_LABEL: Record<KoblingerSlug, string> = {
  oversikt: "Oversikt",
  butikker: "Butikker",
  landings: "Landingssider",
  kanaler: "Kanaler",
  import: "CSV-import",
  webhooks: "Webhooks",
  "psp-hendelser": "PSP-hendelser",
  apinokler: "API-nøkler",
  synclog: "Sync-logg",
  "koblinger-helse-feil": "Helse-feil",
};

const SLUG_TITLES: Record<KoblingerSlug, { crumb: string; title: string; subtitle: string }> = {
  oversikt: {
    crumb: "Oversikt",
    title: "Koblinger",
    subtitle: "Alle kilder, infrastruktur og landingssider — sanntid",
  },
  butikker: {
    crumb: "Butikker",
    title: "Butikker",
    subtitle: "Tilkoblede e-handelsbutikker",
  },
  landings: {
    crumb: "Landingssider",
    title: "Landingssider",
    subtitle: "Publiserte og kladd-landingssider",
  },
  kanaler: {
    crumb: "Kanaler",
    title: "Kanaler",
    subtitle: "Markedsførings-kanaler og kontoer",
  },
  import: {
    crumb: "CSV-import",
    title: "CSV-import",
    subtitle: "Importér butikker, kunder og produkter",
  },
  webhooks: {
    crumb: "Webhooks",
    title: "Webhooks",
    subtitle: "Sanntids-hendelser fra koblede plattformer — leveringer, latens og feil",
  },
  apinokler: {
    crumb: "API-nøkler",
    title: "API-nøkler",
    subtitle: "Tilkoblinger, skopes, bruksvolum og rotasjon på tvers av plattformer",
  },
  synclog: {
    crumb: "Sync-logg",
    title: "Sync-logg",
    subtitle: "Sanntids-events fra alle tilkoblede kilder",
  },
  "koblinger-helse-feil": {
    crumb: "Helse-feil",
    title: "Helse-feil",
    subtitle: "Kilder med kritisk helse-status — sjekk og rett opp",
  },
  "psp-hendelser": {
    crumb: "PSP-hendelser",
    title: "PSP-hendelser",
    subtitle: "Innkommende webhook-events fra Stripe, Vipps og Klarna — med replay",
  },
};

function isKoblingerSlug(value: string): value is KoblingerSlug {
  return value in SLUG_PANE;
}

const PLATFORM_COLORS: Record<string, string> = {
  woocommerce: "#7B57AB",
  shopify: "#95BF47",
  webflow: "#146EF5",
  wix: "#000000",
  squarespace: "#000000",
  magento: "#EE672F",
  bigcommerce: "#121118",
  custom: "#64748B",
  meta: "#0668E1",
  facebook: "#0668E1",
  google: "#4285F4",
  google_ads: "#4285F4",
  tiktok: "#000000",
  klaviyo: "#FF6900",
  resend: "#000000",
  twilio: "#F22F46",
};

function platformColor(key: string): string {
  return PLATFORM_COLORS[key.toLowerCase()] ?? "#64748B";
}

// Task #393 — Helse-prikk gjenbrukt fra KildeDetalj. Viser aggregert helse fra
// `source_health_checks` ved siden av hver kilde-rad i Koblinger-hub.
function HealthDot({ tone, title }: { tone: "ok" | "warn" | "crit" | "unknown"; title?: string }) {
  const color =
    tone === "ok" ? "#10B981" : tone === "warn" ? "#F59E0B" : tone === "crit" ? "#F43F5E" : "#94A3B8";
  return (
    <span
      title={title}
      className="inline-block w-2 h-2 rounded-full shrink-0"
      style={{ background: color, boxShadow: tone === "unknown" ? undefined : `0 0 6px ${color}` }}
      aria-hidden="true"
      data-testid={`health-dot-${tone}`}
    />
  );
}

function formatHealthTooltip(row: SourceHealthSummaryRow | undefined): string {
  if (!row) return "Ingen helse-sjekk registrert ennå";
  const when = row.lastRunAt ? new Date(row.lastRunAt).toLocaleString("nb-NO") : "ukjent tid";
  const note = row.note ? ` — ${row.note}` : "";
  return `Sist sjekk: ${when}${note}`;
}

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

export default function KoblingerHub() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const hubParam = params.get("hub");
  const sourceParam = params.get("source");

  if (hubParam === "marked" && sourceParam && PLATFORM_TITLE[sourceParam]) {
    return <MarkedPlatformView source={sourceParam} />;
  }

  return <KoblingerHubInner />;
}

function MarkedPlatformView({ source }: { source: string }) {
  const { t } = useTranslation();
  const titles = PLATFORM_TITLE[source];
  return (
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Marked & vekst", "Plattform-koblinger", titles.crumb]}
      pageTitle={titles.title}
      pageSubtitle={titles.subtitle}
      nav={markedNav(source)}
      accent={markedAccent}
      liveLabel="LIVE"
      headerActions={
        <>
          <button className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider" data-testid={`btn-test-${source}`}>{t("adminPages.koblingerHub.testConnection")}</button>
          <button className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider" style={{ background: markedAccent.hex }} data-testid={`btn-konfig-${source}`}>{t("adminPages.koblingerHub.configure")}</button>
        </>
      }
    >
      <OversiktPane />
    </NerveShell>
  );
}

// Task #705 — Trekker ut den aktive faner-slug-en fra URL-en. Tidligere
// returnerte denne én av fem "panes", men siden vi nå viser ni klikkbare
// faner i selve hub-en (slik at sidebar-en kan rulle dem opp i én lenke)
// holder vi på den fulle slug-verdien.
function slugFromPath(path: string): KoblingerSlug {
  const match = path.match(/^\/admin\/koblinger\/([^/?#]+)/);
  if (!match) return "oversikt";
  const slug = match[1];
  return isKoblingerSlug(slug) ? slug : "oversikt";
}

function slugUrl(slug: KoblingerSlug): string {
  return slug === "oversikt" ? "/admin/koblinger" : `/admin/koblinger/${slug}`;
}

function KoblingerHubInner() {
  const { t } = useTranslation();
  const [location, setLocation] = useLocation();
  const [activeSlug, setActiveSlug] = useState<KoblingerSlug>(() => slugFromPath(location));
  const parentNavSelect = useNerveNavSelect();
  const qc = useQueryClient();

  // Dialog-tilstand for header-knappene
  const [nyKoblingOpen, setNyKoblingOpen] = useState(false);
  const [testAlleOpen, setTestAlleOpen] = useState(false);
  const [frontWizardOpen, setFrontWizardOpen] = useState(false);

  // Hent samme data som OversiktPane bruker — React Query cacher resultatet,
  // så dette gir ingen ekstra fetch når OversiktPane allerede er montert.
  // Vi trenger listen for å vite hvilke kilder som faktisk kan testes.
  const sitesQ = useAdminSites();
  const connQ = useMarketingConnections();

  // Task #705 — Helse-feil-tellen henvises på Helse-feil-fanen som badge.
  // Bruker samme /api/admin/sidebar-counts som sidebar-en så vi viser
  // konsistent tall.
  const sidebarCountsQ = useSidebarCounts("koblinger" as SidebarHubKey);
  const helseFeilCount =
    typeof sidebarCountsQ.counts["koblinger-helse-feil"] === "number"
      ? sidebarCountsQ.counts["koblinger-helse-feil"]
      : 0;
  // Task #3153 — Uprosesserte PSP-hendelser eldre enn 15 min.
  const pspUnprocessedCount =
    typeof sidebarCountsQ.counts["psp-hendelser"] === "number"
      ? sidebarCountsQ.counts["psp-hendelser"]
      : 0;

  const testbareKilder = useMemo(() => {
    const kilder: { id: string; navn: string }[] = [];
    for (const s of sitesQ.data ?? []) {
      if (s.isActive === false) continue;
      kilder.push({ id: `site-${s.id}`, navn: s.displayName ?? s.name });
    }
    for (const c of connQ.data ?? []) {
      // Hopp over koblinger som ikke er etablert ennå — å teste en
      // "disconnected"-rad er garantert feil og oppblåser feiltallet.
      if (c.status === "disconnected" || c.status === null) continue;
      kilder.push({ id: `conn-${c.id}`, navn: `${c.platform}-kobling` });
    }
    return kilder.sort((a, b) => a.navn.localeCompare(b.navn, "nb"));
  }, [sitesQ.data, connQ.data]);

  // Hold fanene i sync når brukeren navigerer fram/tilbake i nettleseren
  // eller klikker en sidebar-lenke som endrer URL-en.
  useEffect(() => {
    const next = slugFromPath(location);
    setActiveSlug((prev) => (prev === next ? prev : next));
  }, [location]);

  // Task #705 — Sidebar-en har bare én "Oversikt"-lenke for KoblingerHub
  // etter rydden. Highlightingen skal forbli på "oversikt" uansett hvilken
  // intern fane brukeren har åpen.
  const nav = useKoblingerNav("oversikt");

  const switchSlug = (slug: KoblingerSlug) => {
    setActiveSlug(slug);
    const target = slugUrl(slug);
    if (location !== target) setLocation(target);
  };

  const handleNavSelect = (id: string, currentHub?: Parameters<NonNullable<typeof parentNavSelect>>[1]) => {
    if (isKoblingerSlug(id)) {
      switchSlug(id);
      return;
    }
    parentNavSelect?.(id, currentHub);
  };

  const titles = SLUG_TITLES[activeSlug];
  const pane = SLUG_PANE[activeSlug];

  // Når brukeren velger "WooCommerce-tilkobling" i Ny-kobling-dialogen:
  // rull til oversikten der WooConnectionPanel ligger øverst på siden.
  // Panelet har sin egen "Koble til"-knapp som åpner dets interne wizard.
  function handleOpenWooPanel() {
    if (activeSlug !== "oversikt") {
      switchSlug("oversikt");
    }
    // Vent til oversikten er rendret før vi scroller.
    setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 50);
  }

  return (
    <NerveNavSelectProvider value={handleNavSelect}>
      <NerveShell
        activeHub="koblinger"
        brand="Ditt Produkt"
        productName="KOBLINGER"
        pageCrumbs={["MatrixCore", "Koblinger", titles.crumb]}
        pageTitle={titles.title}
        pageSubtitle={titles.subtitle}
        nav={nav}
        accent={accent}
        liveLabel="ALLE SYNKER"
        headerActions={
          <>
            <button
              type="button"
              onClick={() => setTestAlleOpen(true)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider"
              data-testid="btn-test-syncer"
            >
              {t("adminPages.koblingerHub.testAllBtn")}
            </button>
            <button
              type="button"
              onClick={() => setNyKoblingOpen(true)}
              className="px-3 py-1.5 text-xs text-white rounded-md font-mono tracking-wider"
              style={{ background: accent.hex }}
              data-testid="btn-ny-kobling"
            >
              {t("adminPages.koblingerHub.newConnBtn")}
            </button>
          </>
        }
      >
        <KoblingerTabBar
          activeSlug={activeSlug}
          onSelect={switchSlug}
          helseFeilCount={helseFeilCount}
        />
        {pane === "oversikt" && <OversiktPane />}
        {pane === "kilder" && <KilderPane filter={activeSlug === "kanaler" ? "kanaler" : activeSlug === "landings" ? "landings" : activeSlug === "import" ? "import" : activeSlug === "butikker" ? "butikker" : "alle"} />}
        {pane === "webhooks" && <WebhooksPanel embedded />}
        {pane === "apinokler" && <ApiNoklerPanel embedded />}
        {pane === "synclog" && <SyncLoggPanel embedded />}
        {pane === "psp-hendelser" && <PspHendelserPanel embedded />}
        <div data-testid="container-hub-koblinger" className="hidden" aria-hidden="true" />
      </NerveShell>

      {nyKoblingOpen && (
        <NyKoblingDialog
          onClose={() => setNyKoblingOpen(false)}
          onOpenFrontWizard={() => setFrontWizardOpen(true)}
          onOpenWooPanel={handleOpenWooPanel}
        />
      )}

      {testAlleOpen && (
        <TestAlleDialog
          onClose={() => setTestAlleOpen(false)}
          kilder={testbareKilder}
        />
      )}

      {frontWizardOpen && (
        <FrontProvisioningWizard
          onClose={() => setFrontWizardOpen(false)}
          onCreated={async () => {
            // Når en ny front er opprettet, refresh kilde-listen så den dukker
            // opp i oversikten og kan testes.
            await qc.invalidateQueries({ queryKey: ["/api/admin/sites"] });
          }}
        />
      )}
    </NerveNavSelectProvider>
  );
}

// Task #705 — Klikkbar fane-bryter inne på selve hub-en. Erstatter de åtte
// sidebar-snarveiene som tidligere lå under Koblinger og pekte hit. Hver
// fane navigerer til samme URL som før (`/admin/koblinger/<slug>`) så
// bookmarks fortsatt virker.
function KoblingerTabBar({
  activeSlug,
  onSelect,
  helseFeilCount,
}: {
  activeSlug: KoblingerSlug;
  onSelect: (slug: KoblingerSlug) => void;
  helseFeilCount: number;
}) {
  return (
    <div
      className="flex flex-wrap gap-1 border-b border-slate-200 -mt-2 mb-4"
      role="tablist"
      data-testid="tabs-koblinger"
    >
      {SLUG_ORDER.map((slug) => {
        const isActive = slug === activeSlug;
        const showHelseBadge = slug === "koblinger-helse-feil" && helseFeilCount > 0;
        const showPspBadge = slug === "psp-hendelser" && pspUnprocessedCount > 0;
        return (
          <button
            key={slug}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(slug)}
            className={`relative px-3 py-2 text-[12px] font-medium tracking-tight transition border-b-2 ${
              isActive
                ? "text-slate-900 border-emerald-600"
                : "text-slate-500 border-transparent hover:text-slate-800 hover:border-slate-300"
            }`}
            data-testid={`tab-${slug}`}
          >
            <span className="inline-flex items-center gap-2">
              {SLUG_LABEL[slug]}
              {showHelseBadge && (
                <span
                  className="text-[9px] px-1.5 py-0.5 rounded-sm font-mono tabular-nums text-white"
                  style={{ background: "rgb(244 63 94)", boxShadow: "0 0 8px rgba(244,63,94,0.6)" }}
                  data-testid="badge-tab-koblinger-helse-feil"
                >
                  {helseFeilCount}
                </span>
              )}
              {showPspBadge && (
                <span
                  className="text-[9px] px-1.5 py-0.5 rounded-sm font-mono tabular-nums text-white"
                  style={{ background: "rgb(245 158 11)", boxShadow: "0 0 8px rgba(245,158,11,0.6)" }}
                  data-testid="badge-tab-psp-hendelser"
                >
                  {pspUnprocessedCount}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

type CombinedSource = {
  id: string;
  name: string;
  type: "Butikk" | "Landingsside" | "Markedsføring";
  platform: string;
  domain: string;
  status: "ok" | "warn" | "crit" | "info";
  statusLabel: string;
  last: string;
  events: string;
  color: string;
};

function buildCombinedSources(
  sites: AdminSiteRow[],
  campaignPages: CampaignPageRow[],
  connections: MarketingConnectionRow[],
): CombinedSource[] {
  const out: CombinedSource[] = [];
  for (const s of sites) {
    let domain = s.baseUrl;
    try {
      domain = new URL(s.baseUrl).hostname;
    } catch {
      /* keep raw */
    }
    out.push({
      id: `site-${s.id}`,
      name: s.displayName ?? s.name,
      type: "Butikk",
      platform: s.siteType ?? "Custom",
      domain,
      status: s.isActive === false ? "crit" : "ok",
      statusLabel: s.isActive === false ? "! av" : "● live",
      last: formatRelative(s.updatedAt),
      events: "—",
      color: platformColor(s.siteType ?? "custom"),
    });
  }
  for (const p of campaignPages) {
    const status: CombinedSource["status"] = p.status === "published" ? "ok" : p.status === "draft" ? "info" : "warn";
    out.push({
      id: `cp-${p.id}`,
      name: p.title,
      type: "Landingsside",
      platform: p.pageType,
      domain: `/${p.slug}`,
      status,
      statusLabel:
        p.status === "published" ? "● publisert" : p.status === "draft" ? "○ kladd" : `▲ ${p.status}`,
      last: formatRelative(p.publishedAt ?? p.updatedAt),
      events: p.views != null ? new Intl.NumberFormat("nb-NO").format(p.views) : "—",
      color: "#7C3AED",
    });
  }
  for (const c of connections) {
    const errs = c.consecutiveErrors ?? 0;
    const status: CombinedSource["status"] = errs >= 3 ? "crit" : errs > 0 ? "warn" : "ok";
    const statusLabel =
      errs >= 3 ? `${errs} feil på rad` : errs > 0 ? "▲ tregt" : "● live";
    out.push({
      id: `conn-${c.id}`,
      name: `${c.platform}-kobling`,
      type: "Markedsføring",
      platform: c.platform,
      domain: c.platform.toLowerCase(),
      status,
      statusLabel,
      last: formatRelative(c.lastSyncAt ?? c.lastSuccessfulSync ?? c.updatedAt),
      events: "—",
      color: platformColor(c.platform),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "nb"));
}

function OversiktPane() {
  const sitesQ = useAdminSites();
  const cpQ = useCampaignPages();
  const connQ = useMarketingConnections();
  const webhooksQ = useAdminWebhooks();
  const statsQ = useIntegrationsStats();
  const healthQ = useSourceHealthSummary();
  const qc = useQueryClient();

  const sites = sitesQ.data ?? [];
  const campaignPages = cpQ.data ?? [];
  const connections = connQ.data ?? [];
  const webhooks = webhooksQ.data ?? [];

  const sources = useMemo(
    () => buildCombinedSources(sites, campaignPages, connections),
    [sites, campaignPages, connections],
  );

  // Task #393 — Map sourceId → siste helse-rad for rask oppslag i tabellen.
  const healthBySource = useMemo(() => {
    const m = new Map<string, SourceHealthSummaryRow>();
    for (const r of healthQ.data?.rows ?? []) m.set(r.sourceId, r);
    return m;
  }, [healthQ.data]);
  const healthCriticalCount = useMemo(
    () => (healthQ.data?.rows ?? []).filter((r) => r.status === "crit").length,
    [healthQ.data],
  );

  // Synkron "Test kobling nå" — trigger jobb for én kilde og refresh alle
  // helserelaterte queries så hub-en oppdateres umiddelbart.
  const [testingId, setTestingId] = useState<string | null>(null);
  const [lastTestResult, setLastTestResult] = useState<SourceHealthTestResult | null>(null);
  const handleTestNow = async (sourceId: string) => {
    setTestingId(sourceId);
    setLastTestResult(null);
    try {
      const result = await adminModulesApi.testSourceHealthNow(sourceId);
      setLastTestResult(result);
      await qc.invalidateQueries({ queryKey: ["/api/admin/sources/health-summary"] });
      await qc.invalidateQueries({ queryKey: ["/api/admin/sources/health", sourceId] });
      await qc.invalidateQueries({ queryKey: ["/api/admin/sidebar-counts"] });
    } catch (err) {
      setLastTestResult({
        sourceId,
        sourceName: sourceId,
        status: "crit",
        note: err instanceof Error ? err.message : String(err),
        durationMs: 0,
      });
    } finally {
      setTestingId(null);
    }
  };

  const isLoading = sitesQ.isLoading || cpQ.isLoading || connQ.isLoading || webhooksQ.isLoading;
  const error = sitesQ.error || cpQ.error || connQ.error || webhooksQ.error;

  const counts = useMemo(() => {
    const aktiveSites = sites.filter((s) => s.isActive !== false).length;
    const aktiveCp = campaignPages.filter((p) => p.status === "published").length;
    const aktiveConn = connections.filter((c) => (c.consecutiveErrors ?? 0) === 0).length;
    const aktive = aktiveSites + aktiveCp + aktiveConn;
    const totalt = sources.length;
    const aktiveWebhooks = webhooks.filter((w) => w.isActive).length;
    const totalEvents24h = (statsQ.data?.webhooksTotal ?? 0) + (statsQ.data?.syncErrors24h ?? 0);
    return { aktive, totalt, aktiveWebhooks, totalEvents24h };
  }, [sites, campaignPages, connections, sources, webhooks, statsQ.data]);

  const aiItems: Parameters<typeof AiInsightRow>[0]["items"] = [];
  if (error) {
    aiItems.push({
      tone: "kritisk",
      label: "DATAFEIL",
      text: "Klarte ikke å hente koblings-status fra serveren.",
      sub: String((error as Error).message ?? error),
    });
  } else if (!isLoading && sources.length === 0) {
    aiItems.push({
      tone: "advarsel",
      label: "INGEN KOBLINGER",
      text: "Ingen kilder, landingssider eller markedsførings-koblinger er konfigurert.",
      sub: "Legg til en butikk eller landingsside for å komme i gang.",
    });
  } else {
    const trege = sources.filter((s) => s.status === "warn").length;
    const nede = sources.filter((s) => s.status === "crit").length;
    if (healthCriticalCount > 0) {
      aiItems.push({
        tone: "kritisk",
        label: "HELSE-FEIL",
        text: `${healthCriticalCount} kilde${healthCriticalCount === 1 ? "" : "r"} har siste auto-sjekk i status «kritisk».`,
        sub: "Bakgrunnsjobben skriver ny rad hver 10. min — kjør «Test kobling nå» for umiddelbar verifisering.",
      });
    }
    if (nede > 0) {
      aiItems.push({
        tone: "kritisk",
        label: "OPPMERKSOM",
        text: `${nede} kilde${nede === 1 ? "" : "r"} er nede`,
        sub: "Sjekk feilrapport for detaljer.",
      });
    }
    if (trege > 0) {
      aiItems.push({
        tone: "advarsel",
        label: "ADVARSEL",
        text: `${trege} kilde${trege === 1 ? "" : "r"} svarer tregt.`,
        sub: "Inspiser sync-logg for å finne årsaken.",
      });
    }
    if (statsQ.data && statsQ.data.syncErrors24h > 0) {
      aiItems.push({
        tone: "advarsel",
        label: "SYNC-FEIL",
        text: `${statsQ.data.syncErrors24h} sync-feil siste 24 timer`,
        sub: "Se sync-loggen for å spille av eller markere som løst.",
      });
    }
    if (aiItems.length === 0) {
      aiItems.push({
        tone: "mulighet",
        label: "ALT GRØNT",
        text: "Alle koblinger leverer normalt.",
        sub: "Ingen aktive sync-feil eller treghet registrert.",
      });
    }
  }

  return (
    <>
      <WooConnectionPanel />
      <WooBackfillCard />
      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label={"AKTIVE KOBLINGER"}
          value={isLoading ? "…" : String(counts.aktive)}
          sub={`av ${counts.totalt} registrerte`}
          icon="⊕"
        />
        <KpiCard
          accent={accent}
          label="WEBHOOKS"
          value={isLoading ? "…" : String(counts.aktiveWebhooks)}
          sub={`av ${webhooks.length} totalt`}
          icon="↻"
        />
        <KpiCard
          accent={accent}
          label={"SYNC-FEIL 24T"}
          value={statsQ.isLoading ? "…" : statsQ.data ? String(statsQ.data.syncErrors24h) : "—"}
          sub={statsQ.data?.lastSync?.startedAt ? `sist sync ${formatRelative(statsQ.data.lastSync.startedAt)}` : "ingen sync registrert"}
          deltaTone={statsQ.data && statsQ.data.syncErrors24h > 0 ? "down" : "up"}
          icon="!"
        />
        <KpiCard
          accent={accent}
          label="LANDINGSSIDER"
          value={cpQ.isLoading ? "…" : String(campaignPages.filter((p) => p.status === "published").length)}
          sub={`av ${campaignPages.length} totalt`}
          icon="▦"
        />
      </div>

      {aiItems.length > 0 && <AiInsightRow items={aiItems} />}

      <div className="grid grid-cols-3 gap-4">
        <Card
          title="Aktive koblinger"
          subtitle={
            isLoading
              ? "Laster …"
              : sources.length === 0
                ? "Ingen kilder registrert ennå"
                : `${sources.length} kilder sortert`
          }
          className="col-span-2"
          action={<button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid="btn-se-logg">SE LOGG →</button>}
        >
          {isLoading && (
            <div className="py-8 text-center text-[12px] text-slate-500" data-testid="text-loading-koblinger">
              Laster koblinger …
            </div>
          )}
          {!isLoading && error && (
            <div className="py-6 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-3" data-testid="text-error-koblinger">
              <div className="font-semibold">Klarte ikke hente koblinger</div>
              <div className="font-mono text-[11px] mt-1">{String((error as Error).message ?? error)}</div>
            </div>
          )}
          {!isLoading && !error && sources.length === 0 && (
            <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-koblinger">
              <div className="text-[13px] font-semibold text-slate-700">Ingen koblinger registrert</div>
              <div className="text-[12px] text-slate-500 mt-1">{"Når du legger til butikker, landingssider eller markedsførings-kontoer dukker de opp her."}</div>
              <div className="text-[10px] font-mono tracking-wider text-slate-400 mt-2">IKKE AKTIVERT</div>
            </div>
          )}
          {!isLoading && !error && sources.length > 0 && (
            <div className="overflow-x-auto">
              {lastTestResult && (
                <div
                  className={`mb-2 text-[11px] px-3 py-2 rounded border ${
                    lastTestResult.status === "ok"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : lastTestResult.status === "warn"
                        ? "bg-amber-50 border-amber-200 text-amber-800"
                        : "bg-rose-50 border-rose-200 text-rose-800"
                  }`}
                  data-testid="text-test-result"
                >
                  <span className="font-semibold">{lastTestResult.sourceName}</span>: {lastTestResult.status.toUpperCase()} — {lastTestResult.note} ({lastTestResult.durationMs} ms)
                </div>
              )}
              <table className="w-full text-sm">
                <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 font-medium w-6"></th>
                    <th className="text-left py-2 font-medium">Navn</th>
                    <th className="text-left py-2 font-medium">Plattform</th>
                    <th className="text-left py-2 font-medium">Domene</th>
                    <th className="text-left py-2 font-medium">Status</th>
                    <th className="text-right py-2 font-medium">Sist sync</th>
                    <th className="text-right py-2 font-medium">Visninger</th>
                    <th className="text-right py-2 font-medium">Helse</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sources.map((k) => {
                    const health = healthBySource.get(k.id);
                    const tone: "ok" | "warn" | "crit" | "unknown" = health?.status ?? "unknown";
                    const tooltip = formatHealthTooltip(health);
                    const supportsTest = k.id.startsWith("site-") || k.id.startsWith("conn-");
                    return (
                      <tr key={k.id} className="hover:bg-slate-50 transition" data-testid={`row-kobling-${k.id}`}>
                        <td className="py-2.5">
                          <span data-testid={`health-${k.id}`}><HealthDot tone={tone} title={tooltip} /></span>
                        </td>
                        <td className="py-2.5 font-medium text-slate-800" data-testid={`text-kobling-name-${k.id}`}>{k.name}</td>
                        <td className="py-2.5">
                          <span className="inline-flex items-center gap-1.5 text-[11px]">
                            <span className="w-2 h-2 rounded-sm" style={{ background: k.color }} />
                            <span className="text-slate-600">{k.platform}</span>
                          </span>
                        </td>
                        <td className="py-2.5 text-[11px] text-slate-500 font-mono">{k.domain}</td>
                        <td className="py-2.5">
                          <StatusPill tone={k.status}>{k.statusLabel}</StatusPill>
                        </td>
                        <td className="py-2.5 text-right text-[11px] text-slate-500 font-mono">{k.last}</td>
                        <td className="py-2.5 text-right font-semibold text-slate-800 tabular-nums">{k.events}</td>
                        <td className="py-2.5 text-right">
                          {supportsTest ? (
                            <button
                              onClick={() => handleTestNow(k.id)}
                              disabled={testingId === k.id}
                              className="text-[10px] font-mono tracking-wider border border-slate-300 rounded px-2 py-1 hover:bg-slate-100 disabled:opacity-50"
                              data-testid={`btn-test-now-${k.id}`}
                              title={tooltip}
                            >
                              {testingId === k.id ? "TESTER…" : "⟳ TEST NÅ"}
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-mono" title="Helsesjekk gjelder kun butikker og kanaler">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card title="Legg til ny" subtitle="To veier — begge tar ~3 min">
            <div className="space-y-2.5">
              <button
                className="w-full p-3 rounded-md text-left text-white relative overflow-hidden group"
                style={{ background: `linear-gradient(135deg, ${accent.hex} 0%, #047857 100%)`, boxShadow: `0 4px 14px -4px ${accent.hex}aa` }}
                data-testid="btn-vei-a"
              >
                <div className="text-[10px] tracking-[0.2em] uppercase font-mono opacity-90">VEI A</div>
                <div className="text-base font-semibold mt-0.5">+ Koble eksisterende butikk</div>
                <div className="text-[11px] opacity-90 mt-0.5">Woo · Shopify · Webflow · Custom URL</div>
              </button>
              <button
                className="w-full p-3 rounded-md text-left text-white relative overflow-hidden group"
                style={{ background: "linear-gradient(135deg, #7C3AED 0%, #5B21B6 100%)", boxShadow: "0 4px 14px -4px #7C3AEDaa" }}
                data-testid="btn-vei-b"
              >
                <div className="text-[10px] tracking-[0.2em] uppercase font-mono opacity-90">VEI B</div>
                <div className="text-base font-semibold mt-0.5">+ Bygg ny landingsside</div>
                <div className="text-[11px] opacity-90 mt-0.5">{"Velg mal · AI fyller innhold · publiser"}</div>
              </button>
            </div>
          </Card>
        </div>
      </div>

      <Card title={"Støttede plattformer"} subtitle={"Klar-til-bruk integrasjoner — flere på vei"}>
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

// Task #705 — `filter` styrer hvilken type kilder som vises. Når brukeren
// klikker på Butikker / Landingssider / Kanaler / CSV-import-fanene speiles
// valget i URL-en og denne pane-en filtrerer den kombinerte kilde-listen.
type KilderFilter = "alle" | "butikker" | "landings" | "kanaler" | "import";

function KilderPane({ filter = "alle" }: { filter?: KilderFilter } = {}) {
  const sitesQ = useAdminSites();
  const cpQ = useCampaignPages();
  const connQ = useMarketingConnections();

  const sites = sitesQ.data ?? [];
  const campaignPages = cpQ.data ?? [];
  const connections = connQ.data ?? [];

  const allSources = useMemo(
    () => buildCombinedSources(sites, campaignPages, connections),
    [sites, campaignPages, connections],
  );

  const sources = useMemo(() => {
    if (filter === "butikker") return allSources.filter((s) => s.type === "Butikk");
    if (filter === "landings") return allSources.filter((s) => s.type === "Landingsside");
    if (filter === "kanaler") return allSources.filter((s) => s.type === "Markedsføring");
    if (filter === "import") return [];
    return allSources;
  }, [allSources, filter]);

  const isLoading = sitesQ.isLoading || cpQ.isLoading || connQ.isLoading;
  const error = sitesQ.error || cpQ.error || connQ.error;

  const counts = useMemo(() => {
    const butikker = sites.length;
    const landings = campaignPages.length;
    const kanaler = connections.length;
    const domener = new Set(
      sites
        .map((s) => {
          try {
            return new URL(s.baseUrl).hostname;
          } catch {
            return s.baseUrl;
          }
        })
        .concat(connections.map((c) => c.platform.toLowerCase())),
    ).size;
    return { butikker, landings, kanaler, domener };
  }, [sites, campaignPages, connections]);

  return (
    <>
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="BUTIKKER" value={isLoading ? "…" : String(counts.butikker)} sub="fra /api/admin/sites" icon="$" />
        <KpiCard accent={accent} label="LANDINGSSIDER" value={isLoading ? "…" : String(counts.landings)} sub="fra /api/campaign-pages" icon="▦" />
        <KpiCard accent={accent} label="KANALER" value={isLoading ? "…" : String(counts.kanaler)} sub={"markedsførings-koblinger"} icon="≡" />
        <KpiCard accent={accent} label="CSV-IMPORT" value="—" sub={"ingen importør registrert"} icon="→" />
      </div>

      <div className="rounded-md border border-amber-200 bg-amber-50 p-3" data-testid="banner-csv-import">
        <div className="flex items-start gap-3">
          <span className="w-6 h-6 rounded grid place-items-center bg-amber-200 text-amber-800 text-[12px] shrink-0">!</span>
          <div className="flex-1">
            <div className="text-[12px] font-semibold text-amber-900">CSV-import er ikke aktivert</div>
            <div className="text-[11px] text-amber-800 mt-0.5">
              {"Det finnes ingen CSV-importør i nåværende build. Når en planlegger eller manuell import legges til vil status og logg vises her."}
            </div>
            <div className="text-[10px] font-mono tracking-wider text-amber-700 mt-1">IKKE AKTIVERT</div>
          </div>
        </div>
      </div>

      <Card
        title={
          filter === "butikker"
            ? "Butikker"
            : filter === "landings"
              ? "Landingssider"
              : filter === "kanaler"
                ? "Kanaler"
                : filter === "import"
                  ? "CSV-import"
                  : "Alle kilder"
        }
        subtitle={
          isLoading
            ? "Laster …"
            : filter === "import"
              ? "CSV-importør er ikke aktivert i denne builden"
              : sources.length === 0
                ? "Ingen kilder registrert"
                : `${sources.length} kilder i katalog/ordre-kø`
        }
      >
        {isLoading && (
          <div className="py-8 text-center text-[12px] text-slate-500" data-testid="text-loading-kilder">
            Laster kilder …
          </div>
        )}
        {!isLoading && error && (
          <div className="py-6 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-3" data-testid="text-error-kilder">
            <div className="font-semibold">Klarte ikke hente kilder</div>
            <div className="font-mono text-[11px] mt-1">{String((error as Error).message ?? error)}</div>
          </div>
        )}
        {!isLoading && !error && sources.length === 0 && (
          <div className="py-8 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-center" data-testid="empty-kilder">
            <div className="text-[13px] font-semibold text-slate-700">{"Ingen kilder registrert ennå"}</div>
            <div className="text-[12px] text-slate-500 mt-1">{"Legg til en butikk, landingsside eller markedsførings-konto."}</div>
            <div className="text-[10px] font-mono tracking-wider text-slate-400 mt-2">IKKE AKTIVERT</div>
          </div>
        )}
        {!isLoading && !error && sources.length > 0 && (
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
                {sources.map((k, i) => (
                  <tr key={k.id} className="hover:bg-slate-50 transition" data-testid={`row-kilde-${i}`}>
                    <td className="py-2.5 font-medium text-slate-800" data-testid={`text-kilde-name-${k.id}`}>{k.name}</td>
                    <td className="py-2.5 text-[11px] text-slate-600">{k.type}</td>
                    <td className="py-2.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px]">
                        <span className="w-2 h-2 rounded-sm" style={{ background: k.color }} />
                        <span className="text-slate-600">{k.platform}</span>
                      </span>
                    </td>
                    <td className="py-2.5 text-[11px] text-slate-500 font-mono">{k.domain}</td>
                    <td className="py-2.5">
                      <StatusPill tone={k.status}>{k.statusLabel}</StatusPill>
                    </td>
                    <td className="py-2.5 text-right text-[11px] text-slate-500 font-mono">{k.last}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
