import { useCallback } from "react";
import { useLocation } from "wouter";
import type { HubKey as NerveShellHubKey, PaletteItem } from "@admin-nerve/_shell";

export type HubKey = "v1" | "v2" | "v3" | "v4" | "v5";
export type NerveHubKey = NerveShellHubKey;

type NavTarget =
  | { kind: "tab"; hub: HubKey }
  | { kind: "page"; component: string; params?: Record<string, string> }
  | { kind: "root" }
  | { kind: "overlayParam"; param: string; value: string }
  | { kind: "noop" };

// Hierarkisk nav-id-mapping per NerveShell-hub. Hver hub har sin egen sub-map
// for å unngå id-kollisjoner (f.eks. `studio` betyr Ad-creative i marked-hub
// men Innholds-studio i innhold-hub; `prod` betyr Produkter i nettbutikk-hub
// men Produkt-tekster i innhold-hub osv.).
//
// `_global` er fallback for id-er som er like uansett hub (matrixcore-rail,
// hub-snarveier, admin-seksjon).
const HUB_NAV_MAPS: Record<NerveHubKey | "_global", Record<string, NavTarget>> = {
  _global: {
    // matrixcore-rail på sub-sider
    start: { kind: "root" },
    sok: { kind: "page", component: "GlobalSok" },
    varsler: { kind: "page", component: "Varsler" },
    // hub-snarveier (samme mål som top-hub-stripen)
    "hub-nett": { kind: "tab", hub: "v1" },
    "hub-innhold": { kind: "tab", hub: "v5" },
    "hub-marked": { kind: "tab", hub: "v4" },
    "hub-kobl": { kind: "page", component: "KoblingerHub" },
    // admin-seksjonen
    team: { kind: "page", component: "TeamRoller" },
    innst: { kind: "page", component: "Innstillinger" },
    // tilbake til matrixcore
    core: { kind: "page", component: "MatrixCorePanel" },
  },
  matrixcore: {
    // hub-tiles
    puls: { kind: "tab", hub: "v1" },
    kunder: { kind: "tab", hub: "v2" },
    abo: { kind: "tab", hub: "v3" },
    plass: { kind: "tab", hub: "v4" },
    studio: { kind: "tab", hub: "v5" },
    // verktøy-seksjonen
    ai: { kind: "page", component: "AiAssistent" },
    rapport: { kind: "page", component: "RapportBygger" },
    auto: { kind: "page", component: "Automatiseringer" },
    // oversikt
    aktivitet: { kind: "page", component: "Aktivitet" },
    // organisasjon & sikkerhet
    "org-profil": { kind: "page", component: "OrgProfil" },
    "dom-lok": { kind: "page", component: "DomenerLokaler" },
    sso: { kind: "page", component: "SsoKonfig" },
    "ai-pol": { kind: "page", component: "AiPolicies" },
    audit: { kind: "page", component: "AuditLogg" },
    "fakt-abo": { kind: "page", component: "FakturaAbo" },
  },
  nettbutikk: {
    // sidebar (nettbutikkNav i _shell.tsx)
    puls: { kind: "tab", hub: "v1" },
    // Delte verktøy som beholder nettbutikk-hub via ?hub=nettbutikk.
    rapport: { kind: "page", component: "RapportBygger", params: { hub: "nettbutikk" } },
    ordre: { kind: "page", component: "Ordre" },
    abo: { kind: "tab", hub: "v3" },
    ref: { kind: "page", component: "Refusjoner" },
    svindel: { kind: "page", component: "SvindelSenter" },
    rabatt: { kind: "page", component: "Rabatter" },
    prod: { kind: "page", component: "Produkter" },
    lager: { kind: "page", component: "Lager" },
    anm: { kind: "page", component: "Anmeldelser" },
    review: { kind: "page", component: "Anmeldelser" },
    kunder: { kind: "tab", hub: "v2" },
    // Hub-lokal segment-drawer (åpner over inneværende side via ?segment=0).
    seg: { kind: "overlayParam", param: "segment", value: "0" },
    innboks: { kind: "page", component: "KundeserviceInnboks" },
    rma: { kind: "page", component: "Returbehandling" },
    loyal: { kind: "page", component: "Lojalitetsprogram" },
    gavekort: { kind: "page", component: "Gavekort" },
  },
  innhold: {
    studio: { kind: "tab", hub: "v5" },
    // Delte verktøy som beholder innhold-hub via ?hub=innhold.
    rapport: { kind: "page", component: "RapportBygger", params: { hub: "innhold" } },
    ai: { kind: "page", component: "AiAssistent", params: { hub: "innhold" } },
    art: { kind: "page", component: "Artikler" },
    sider: { kind: "page", component: "Sider" },
    lp: { kind: "page", component: "LandingsBygger" },
    // I innhold-hub betyr `prod` produkt-TEKSTER (artikler-listen filtrert på type=produkt).
    prod: { kind: "page", component: "Artikler", params: { filter: "produkt" } },
    media: { kind: "page", component: "Mediebibliotek" },
    // I innhold-hub betyr `ko` generering-KØ (artikler-listen filtrert på status=ko).
    ko: { kind: "page", component: "Artikler", params: { filter: "ko" } },
    // I innhold-hub betyr `review` til-review-køen (artikler-listen filtrert på status=review).
    review: { kind: "page", component: "Artikler", params: { filter: "review" } },
    auto: { kind: "page", component: "InnholdsAutomatikk" },
    radar: { kind: "page", component: "SeoRadar" },
    kalender: { kind: "page", component: "Publiseringsplan" },
    abtest: { kind: "page", component: "AbTestOppsetter" },
  },
  marked: {
    plass: { kind: "tab", hub: "v4" },
    attr: { kind: "page", component: "Attribusjon" },
    // Delte verktøy som beholder marked-hub via ?hub=marked.
    rapport: { kind: "page", component: "RapportBygger", params: { hub: "marked" } },
    // `kamp` har ingen dedikert liste-side — Markedsplassen er listen.
    // Hovedinngang til wizard er + Lansér kampanje-knappen i MarkedsPlassen.
    kamp: { kind: "tab", hub: "v4" },
    ann: { kind: "page", component: "Annonser" },
    malg: { kind: "page", component: "Malgrupper" },
    studio: { kind: "page", component: "AdCreativeStudio" },
    kalender: { kind: "page", component: "Publiseringsplan", params: { hub: "marked" } },
    // Plattform-snarveier til KoblingerHub som beholder marked-hub i sidebar.
    meta: { kind: "page", component: "KoblingerHub", params: { hub: "marked", source: "meta" } },
    google: { kind: "page", component: "KoblingerHub", params: { hub: "marked", source: "google" } },
    tiktok: { kind: "page", component: "KoblingerHub", params: { hub: "marked", source: "tiktok" } },
    epost: { kind: "page", component: "EpostFlows" },
    sms: { kind: "page", component: "SmsFlows" },
    mal: { kind: "page", component: "MalBibliotek" },
  },
  koblinger: {
    // Alle interne nav-id-er håndteres som faner i KoblingerHub. TAB_ALIAS
    // i komponenten plukker dem opp og bytter aktiv intern tab — inkl.
    // webhooks / apinokler / synclog som rendrer Webhooks/ApiNokler/SyncLogg
    // EMBEDDED inline i samme NerveShell.
    oversikt: { kind: "noop" },
    kilder: { kind: "noop" },
    butikker: { kind: "noop" },
    landings: { kind: "noop" },
    kanaler: { kind: "noop" },
    import: { kind: "noop" },
    // Standalone-sider — ikke embedded som tabs i KoblingerHub.
    tracking: { kind: "page", component: "SporingsSnippets" },
    feil: { kind: "page", component: "Feilrapport" },
    webhooks: { kind: "noop" },
    apinokler: { kind: "noop" },
    synclog: { kind: "noop" },
  },
};

export type AdminNavOptions = {
  currentHub?: HubKey;
  onTabSwitch?: (hub: HubKey) => void;
};

function lookupNavTarget(id: string, currentNerveHub?: NerveHubKey): NavTarget | undefined {
  if (currentNerveHub) {
    const hubMap = HUB_NAV_MAPS[currentNerveHub];
    if (hubMap && id in hubMap) return hubMap[id];
  }
  return HUB_NAV_MAPS._global[id];
}

export function useAdminNavSelect(opts: AdminNavOptions = {}) {
  const [, setLocation] = useLocation();
  return useCallback(
    (id: string, currentNerveHub?: NerveHubKey) => {
      const target = lookupNavTarget(id, currentNerveHub);
      if (!target) return;
      if (target.kind === "noop") return;
      if (target.kind === "tab") {
        if (opts.onTabSwitch && opts.currentHub === target.hub) return;
        if (opts.onTabSwitch) {
          opts.onTabSwitch(target.hub);
        }
        setLocation(`/admin?v=${target.hub}`);
        return;
      }
      if (target.kind === "root") {
        setLocation("/admin");
        return;
      }
      if (target.kind === "overlayParam") {
        if (typeof window === "undefined") return;
        const url = new URL(window.location.href);
        url.searchParams.set(target.param, target.value);
        window.history.pushState(
          { __overlayOwned: target.param },
          "",
          url.pathname + url.search + url.hash,
        );
        // useOverlayParam-hook lytter på popstate — trigger en syntetisk event
        // slik at drawer-host åpnes umiddelbart.
        window.dispatchEvent(new PopStateEvent("popstate"));
        return;
      }
      const query = target.params
        ? "?" + new URLSearchParams(target.params).toString()
        : "";
      setLocation(`/admin/p/${target.component}${query}`);
    },
    [opts.currentHub, opts.onTabSwitch, setLocation],
  );
}

// Hub-strip i toppen av NerveShell: matrixcore / nettbutikk / innhold / marked / koblinger.
// Mapper til admin-shellens fane-system eller en dedikert side.
type HubStripTarget =
  | { kind: "tab"; hub: HubKey }
  | { kind: "page"; component: string };

const HUB_STRIP_MAP: Record<NerveHubKey, HubStripTarget> = {
  matrixcore: { kind: "page", component: "MatrixCorePanel" },
  nettbutikk: { kind: "tab", hub: "v1" },
  innhold: { kind: "tab", hub: "v5" },
  marked: { kind: "tab", hub: "v4" },
  koblinger: { kind: "page", component: "KoblingerHub" },
};

export function useAdminHubStripSelect(opts: AdminNavOptions = {}) {
  const [, setLocation] = useLocation();
  return useCallback(
    (hub: NerveHubKey) => {
      const target = HUB_STRIP_MAP[hub];
      if (!target) return;
      if (target.kind === "tab") {
        if (opts.onTabSwitch && opts.currentHub === target.hub) return;
        if (opts.onTabSwitch) {
          opts.onTabSwitch(target.hub);
        }
        setLocation(`/admin?v=${target.hub}`);
        return;
      }
      setLocation(`/admin/p/${target.component}`);
    },
    [opts.currentHub, opts.onTabSwitch, setLocation],
  );
}

// Kommando-paletten (cmd+k): handlinger og kunde-snarveier mappes til sider.
// `a-kampanje` ruter til SAMME inline-wizard som MarkedsPlassen + Lansér-knapp
// (single entry-point) — ikke til en separat /admin/p/KampanjeWizard-side.
const PALETTE_ACTION_MAP: Record<string, string> = {
  "a-ordre": "NyOrdreModal",
  "a-artikkel": "ArtikkelEditorFullskjerm",
  "a-kobling": "KoblingerHub",
};

export function useAdminPaletteSelect(opts: AdminNavOptions = {}) {
  const [, setLocation] = useLocation();
  const hubStripSelect = useAdminHubStripSelect(opts);
  return useCallback(
    (item: PaletteItem) => {
      // "page" med hub: rut via samme hub-strip-mapping for konsistens
      if (item.kind === "page" && item.hub) {
        hubStripSelect(item.hub);
        return;
      }
      // "action": forhåndsdefinert komponent-mapping (med spesialtilfelle for kampanje-wizard)
      if (item.kind === "action") {
        if (item.id === "a-kampanje") {
          // Bytt til marked-tab og signaliser at MarkedsPlassen skal åpne
          // wizard inline ved montering (?wizard=kampanje).
          if (opts.onTabSwitch) opts.onTabSwitch("v4");
          setLocation("/admin?v=v4&wizard=kampanje");
          return;
        }
        const component = PALETTE_ACTION_MAP[item.id];
        if (component) setLocation(`/admin/p/${component}`);
        return;
      }
      // "customer": gå til kundedetaljer for den valgte kunden. customerId
      // sendes som query-param slik at KundeDetalj kan slå opp riktig kunde
      // i mock-api/customers. Faller tilbake til /admin/p/KundeDetalj uten
      // id (KundeDetalj viser da en standard demo-kunde) hvis paletten ikke
      // har et eksplisitt customerId.
      if (item.kind === "customer") {
        const path = item.customerId
          ? `/admin/p/KundeDetalj?id=${encodeURIComponent(item.customerId)}`
          : "/admin/p/KundeDetalj";
        setLocation(path);
        return;
      }
    },
    [hubStripSelect, opts.onTabSwitch, setLocation],
  );
}
