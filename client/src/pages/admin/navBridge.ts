import { useCallback } from "react";
import { useLocation } from "wouter";
import type { HubKey as NerveShellHubKey, PaletteItem } from "@admin-nerve/shared/_shell";
import { findCanonicalRoute, type HubSlug } from "./_routes";

export type NerveHubKey = NerveShellHubKey;

/**
 * Each entry below maps a sidebar nav-id (as emitted by `_shell.tsx`) to the
 * resulting URL when the user clicks it. The mapping is hierarchical per
 * NerveShell-hub because the same nav-id can mean different things in
 * different hubs (e.g. `studio` is Innholds-studio in the innhold-hub but
 * Ad-creative-studio in the marked-hub; `prod` is Produkter in nettbutikk
 * but Produkt-tekster in innhold).
 *
 * `_global` is the fallback for nav-ids that mean the same thing everywhere
 * (matrixcore-rail, hub-snarveier, admin-seksjon).
 *
 * URLs are emitted as canonical hub-paths (`/admin/<hub>` or
 * `/admin/<hub>/<page>`) so the route matches the rendered content. The
 * legacy power-user fallback `/admin/p/:component` is only used for
 * components that aren't registered in `HUB_ROUTES` (e.g. modals,
 * standalone tools).
 */
type NavTarget =
  /** Hub start page — `/admin/<hub>`, with optional query params. */
  | { kind: "hub"; hub: HubSlug; params?: Record<string, string> }
  /** Specific hub page — `/admin/<hub>/<page>`, with optional query params. */
  | { kind: "hubPage"; hub: HubSlug; page: string; params?: Record<string, string> }
  /** Power-user fallback — `/admin/p/<component>`. Used only for components
   * not present in HUB_ROUTES (modals, full-screen tools, etc.). */
  | { kind: "component"; component: string; params?: Record<string, string> }
  /** Root — `/admin` (MatrixCorePanel). */
  | { kind: "root" }
  /** Open an overlay drawer via search-param without changing route. */
  | { kind: "overlayParam"; param: string; value: string };

export const HUB_NAV_MAPS: Record<NerveHubKey | "_global", Record<string, NavTarget>> = {
  // Task #2965 — Prosjekter & Oppgaver fundament.
  prosjekter: {
    start: { kind: "hub", hub: "prosjekter" },
    mine: { kind: "hubPage", hub: "prosjekter", page: "mine" },
    detalj: { kind: "hubPage", hub: "prosjekter", page: "detalj" },
  },
  _global: {
    // matrixcore-rail på sub-sider
    start: { kind: "root" },
    // hub-snarveier (samme mål som top-hub-stripen)
    "hub-nett": { kind: "hub", hub: "nettbutikk" },
    "hub-innhold": { kind: "hub", hub: "innhold" },
    "hub-marked": { kind: "hub", hub: "marked" },
    "hub-kobl": { kind: "hub", hub: "koblinger" },
    // admin-seksjonen
    innst: { kind: "hubPage", hub: "matrixcore", page: "innst" },
    // tilbake til matrixcore
    core: { kind: "root" },
  },
  matrixcore: {
    // hub-tiles på MatrixCore-startsiden
    puls: { kind: "hub", hub: "nettbutikk" },
    kunder: { kind: "hubPage", hub: "nettbutikk", page: "kunder" },
    abo: { kind: "hubPage", hub: "nettbutikk", page: "abo" },
    plass: { kind: "hub", hub: "marked" },
    studio: { kind: "hub", hub: "innhold" },
    // verktøy-seksjonen
    ai: { kind: "hubPage", hub: "matrixcore", page: "ai" },
    rapport: { kind: "hubPage", hub: "matrixcore", page: "rapport" },
    auto: { kind: "hubPage", hub: "matrixcore", page: "auto" },
    // oversikt
    aktivitet: { kind: "hubPage", hub: "matrixcore", page: "aktivitet" },
    driftsko: { kind: "hubPage", hub: "matrixcore", page: "driftsko" },
    // Task #3064 / #3090 — Drift-innboks + dedikert varsel-preferanser-side.
    "drift-innboks": { kind: "hubPage", hub: "matrixcore", page: "drift-innboks" },
    "varsel-preferanser": { kind: "hubPage", hub: "matrixcore", page: "varsel-preferanser" },
    // organisasjon & sikkerhet
    "org-profil": { kind: "hubPage", hub: "matrixcore", page: "org-profil" },
    // Task #607 — synliggjorte nav-items i MatrixCore → ORGANISASJON.
    // Brandbook + (superadmin-gjemte) Network-admin og Plattform-fakturering
    // ruter til kanoniske hub-sider. Synlighet styres i `_shell.tsx` via
    // `requiresSuperAdmin`-filter; navBridge gir bare URL-mapping.
    brandbook: { kind: "hubPage", hub: "matrixcore", page: "brandbook" },
    network: { kind: "hubPage", hub: "matrixcore", page: "network" },
    "plattform-fakturering": { kind: "hubPage", hub: "matrixcore", page: "plattform-fakturering" },
    setup: { kind: "hubPage", hub: "matrixcore", page: "setup" },
    fronts: { kind: "hubPage", hub: "matrixcore", page: "fronts" },
    temaer: { kind: "hubPage", hub: "matrixcore", page: "temaer" },
    // Task #2100 — Sidebar-en lar brukeren hoppe direkte til en av Temaer-
    // fanene via under-radene. Ids `temaer-overrides` og `temaer-hello`
    // emittes fra `matrixcoreNav` og lander på samme hub-side med riktig
    // `?tab=`-query forhånds-valgt.
    "temaer-overrides": { kind: "hubPage", hub: "matrixcore", page: "temaer", params: { tab: "overrides" } },
    "temaer-hello": { kind: "hubPage", hub: "matrixcore", page: "temaer", params: { tab: "hello" } },
    funksjoner: { kind: "hubPage", hub: "matrixcore", page: "funksjoner" },
    // Modul-katalog (Moduler.tsx). Sidebar-raden under MatrixCore emitter
    // id-en `moduler`, men bridge-entry manglet — klikket døde stille selv
    // om ruten /admin/matrixcore/moduler finnes i `_routes.ts`.
    moduler: { kind: "hubPage", hub: "matrixcore", page: "moduler" },
    // Sidebar-rader under MULTI-FRONT som tidligere ikke navigerte: ruten
    // finnes i `_routes.ts` (StorefrontDeploy/DesignerOversikt/
    // DesignSlotInnhold) og siden i `_shell/`, men HUB_NAV_MAPS manglet
    // bridge-entry — så `useAdminNavSelect` returnerte uten setLocation.
    "storefront-deploy": { kind: "hubPage", hub: "matrixcore", page: "storefront-deploy" },
    "designer-oversikt": { kind: "hubPage", hub: "matrixcore", page: "designer-oversikt" },
    "design-slot-innhold": { kind: "hubPage", hub: "matrixcore", page: "design-slot-innhold" },
  },
  nettbutikk: {
    puls: { kind: "hub", hub: "nettbutikk" },
    rapport: { kind: "hubPage", hub: "nettbutikk", page: "rapport" },
    ordre: { kind: "hubPage", hub: "nettbutikk", page: "ordre" },
    abo: { kind: "hubPage", hub: "nettbutikk", page: "abo" },
    // Abonnement-tilleggsider (Task #386 — plan-editor + kampanje-editor).
    "abo-kampanjer": { kind: "hubPage", hub: "nettbutikk", page: "abo-kampanjer" },
    "abo-planer": { kind: "hubPage", hub: "nettbutikk", page: "abo-planer" },
    // Task #3144 — Revenue Action Queue
    "revenue-senter": { kind: "hubPage", hub: "nettbutikk", page: "revenue-senter" },
    ref: { kind: "hubPage", hub: "nettbutikk", page: "ref" },
    svindel: { kind: "hubPage", hub: "nettbutikk", page: "svindel" },
    rabatt: { kind: "hubPage", hub: "nettbutikk", page: "rabatt" },
    prod: { kind: "hubPage", hub: "nettbutikk", page: "prod" },
    lager: { kind: "hubPage", hub: "nettbutikk", page: "lager" },
    anm: { kind: "hubPage", hub: "nettbutikk", page: "anm" },
    sokeanalyse: { kind: "hubPage", hub: "nettbutikk", page: "sokeanalyse" },
    review: { kind: "hubPage", hub: "nettbutikk", page: "anm" },
    kunder: { kind: "hubPage", hub: "nettbutikk", page: "kunder" },
    // Task #607 — "Segmenter" peker nå til en kanonisk hub-side
    // (/admin/nettbutikk/seg → SegmentBygger) i stedet for en overlay-drawer
    // som var en no-op fra sidebaren. Dette fjerner den døde lenken.
    seg: { kind: "hubPage", hub: "nettbutikk", page: "seg" },
    innboks: { kind: "hubPage", hub: "nettbutikk", page: "innboks" },
    rma: { kind: "hubPage", hub: "nettbutikk", page: "rma" },
    loyal: { kind: "hubPage", hub: "nettbutikk", page: "loyal" },
    gavekort: { kind: "hubPage", hub: "nettbutikk", page: "gavekort" },
    "gavekort-saldo": { kind: "hubPage", hub: "nettbutikk", page: "gavekort-saldo" },
    // ØKONOMI-seksjon — alle pekte fra nettbutikkNav.
    fakturaer: { kind: "hubPage", hub: "nettbutikk", page: "fakturaer" },
    regnskap: { kind: "hubPage", hub: "nettbutikk", page: "regnskap" },
    "regnskap-import": { kind: "hubPage", hub: "nettbutikk", page: "regnskap-import" },
    inkasso: { kind: "hubPage", hub: "nettbutikk", page: "inkasso" },
    // Task #301 — adferdsmotor (også eksponert via /admin/fraud/*-aliasene).
    "fraud-profiles": { kind: "hubPage", hub: "nettbutikk", page: "fraud-profiles" },
    "fraud-signatures": { kind: "hubPage", hub: "nettbutikk", page: "fraud-signatures" },
    // Task #2302 — Multi-channel salg + POS / retail.
    salgskanaler: { kind: "hubPage", hub: "nettbutikk", page: "kanaler" },
    "pos-terminaler": { kind: "hubPage", hub: "nettbutikk", page: "pos-terminaler" },
    "pos-kasse": { kind: "hubPage", hub: "nettbutikk", page: "pos-kasse" },
    "pos-kiosk": { kind: "hubPage", hub: "nettbutikk", page: "pos-kiosk" },
    // Task #730 — sidebar-lenker som tidligere ikke navigerte. Sidene finnes
    // alle i HUB_ROUTES.nettbutikk.pages — manglet bare bridge-mapping.
    tilbud: { kind: "hubPage", hub: "nettbutikk", page: "tilbud" },
    prislister: { kind: "hubPage", hub: "nettbutikk", page: "prislister" },
    innkjop: { kind: "hubPage", hub: "nettbutikk", page: "innkjop" },
    bundles: { kind: "hubPage", hub: "nettbutikk", page: "bundles" },
    // Task #1976 — Bundle-innsikt (kannibalisering + funnel).
    "bundles/innsikt": { kind: "hubPage", hub: "nettbutikk", page: "bundles/innsikt" },
    "pris-import": { kind: "hubPage", hub: "nettbutikk", page: "pris-import" },
    avstemming: { kind: "hubPage", hub: "nettbutikk", page: "avstemming" },
    tvister: { kind: "hubPage", hub: "nettbutikk", page: "tvister" },
    "mva-land": { kind: "hubPage", hub: "nettbutikk", page: "mva-land" },
    // Task #1661 — Dyp-lenkings-aliaser for under-faner. Sidebar-radene er
    // fjernet (eller konsolidert under Økonomi-detaljer/Lager/Abonnementer),
    // men URL-ene består og bridge-mappingen brukes når andre flater
    // (HubTabs, drawers, palette-snarveier) navigerer direkte til en fane.
    bnpl: { kind: "hubPage", hub: "nettbutikk", page: "bnpl" },
    "tomt-snart": { kind: "hubPage", hub: "nettbutikk", page: "tomt-snart" },
    "rebestillings-invitasjoner": { kind: "hubPage", hub: "nettbutikk", page: "rebestillings-invitasjoner" },
    // Task #1661 — Konsolidert ØKONOMI-flate. Sidebar-raden
    // "Økonomi-detaljer" peker til Avstemming som default-fane; faner i
    // OKONOMI_HUB_TABS bytter til søsken-sidene (Tvister, Inkasso, MVA per
    // land, Delbetaling og senere) som beholder sine egne URL-er.
    "okonomi-detaljer": { kind: "hubPage", hub: "nettbutikk", page: "avstemming" },
  },
  innhold: {
    studio: { kind: "hub", hub: "innhold" },
    rapport: { kind: "hubPage", hub: "innhold", page: "rapport" },
    ai: { kind: "hubPage", hub: "innhold", page: "ai" },
    art: { kind: "hubPage", hub: "innhold", page: "art" },
    sider: { kind: "hubPage", hub: "innhold", page: "sider" },
    lp: { kind: "hubPage", hub: "innhold", page: "lp" },
    // I innhold-hub betyr `prod` produkt-TEKSTER (Artikler filtrert på type=produkt).
    prod: { kind: "hubPage", hub: "innhold", page: "prod", params: { filter: "produkt" } },
    media: { kind: "hubPage", hub: "innhold", page: "media" },
    // Task #1662 — Sidebar-rad "Produksjon" åpner Artikler på Kø-fanen.
    // Review-fanen nås via fane-baren inne på siden (eller direkte
    // /admin/innhold/review). De gamle id-ene `ko` og `review` beholdes
    // som dyp-lenkings-aliaser fra eldre URL-er og fra interne snarveier.
    produksjon: { kind: "hubPage", hub: "innhold", page: "ko", params: { filter: "ko" } },
    ko: { kind: "hubPage", hub: "innhold", page: "ko", params: { filter: "ko" } },
    review: { kind: "hubPage", hub: "innhold", page: "review", params: { filter: "review" } },
    auto: { kind: "hubPage", hub: "innhold", page: "auto" },
    radar: { kind: "hubPage", hub: "innhold", page: "radar" },
    kalender: { kind: "hubPage", hub: "innhold", page: "kalender" },
    abtest: { kind: "hubPage", hub: "innhold", page: "abtest" },
    // Task #730 — sidebar-lenker som tidligere ikke navigerte.
    // Task #2098 — `tema` er slått sammen med matrixcore/temaer; aliaset
    // peker på den unifiserte hubben med overrides-fanen aktiv.
    tema: { kind: "hubPage", hub: "matrixcore", page: "temaer", params: { tab: "overrides" } },
    blokker: { kind: "hubPage", hub: "innhold", page: "blokker" },
    kvalitet: { kind: "hubPage", hub: "innhold", page: "kvalitet" },
    cmp: { kind: "hubPage", hub: "innhold", page: "cmp" },
    // Task #882 — Språk-tekster (i18n-redaktør) under Innhold.
    sprak: { kind: "hubPage", hub: "innhold", page: "sprak" },
  },
  marked: {
    plass: { kind: "hub", hub: "marked" },
    attr: { kind: "hubPage", hub: "marked", page: "attr" },
    "trafikk-konvertering": { kind: "hubPage", hub: "marked", page: "trafikk-konvertering" },
    rapport: { kind: "hubPage", hub: "marked", page: "rapport" },
    // `kamp` har ingen dedikert liste-side — Markedsplassen ER listen.
    // Hovedinngang til wizard er "+ Lansér kampanje"-knappen i MarkedsPlassen.
    kamp: { kind: "hub", hub: "marked" },
    ann: { kind: "hubPage", hub: "marked", page: "ann" },
    malg: { kind: "hubPage", hub: "marked", page: "malg" },
    studio: { kind: "hubPage", hub: "marked", page: "studio" },
    kalender: { kind: "hubPage", hub: "marked", page: "kalender" },
    // Plattform-snarveier til KoblingerHub som beholder marked-kontekst i sidebar.
    meta: { kind: "hub", hub: "koblinger", params: { hub: "marked", source: "meta" } },
    google: { kind: "hub", hub: "koblinger", params: { hub: "marked", source: "google" } },
    tiktok: { kind: "hub", hub: "koblinger", params: { hub: "marked", source: "tiktok" } },
    mal: { kind: "hubPage", hub: "marked", page: "mal" },
    // Task #730 — sidebar-lenker som tidligere ikke navigerte.
    "studio-ko": { kind: "hubPage", hub: "marked", page: "studio-ko" },
    // Task #2274 — `epost`/`sms`/`push` ble fjernet fra `markedNav` da
    // Task #2114 konsoliderte e-post/SMS/push-flytene til ett menyvalg
    // (`meldinger`). Eldre URL-er som `/admin/marked/{epost,sms,push}`
    // blir nå redirected til `/admin/marked/meldinger?channel=…` av
    // `_routes.ts`, så bridge-mappingen for id-ene trengs ikke lenger.
    kryss: { kind: "hubPage", hub: "marked", page: "kryss" },
    utboks: { kind: "hubPage", hub: "marked", page: "utboks" },
    affiliates: { kind: "hubPage", hub: "marked", page: "affiliates" },
    // Task #1663 — Markedsføring → Innsikt-rydding. Sidebar-en under
    // INNSIKT er konsolidert til 2 menyvalg ("Tilfredshet" og
    // "Undersøkelser") og PARTNER + LIVE er slått sammen til én seksjon.
    // Bridge-mappingene under peker hver sidebar-id til den kanoniske
    // standard-fanen (Oppsett for Tilfredshet, Bygger for Undersøkelser).
    // De gamle slug-ene (`tilfredshets-rapport`, `und-status`,
    // `godkjennings-ko`) består som hub-pages og fanger fane-clicks via
    // `<Link>` i HubTabs uten å gå gjennom navBridge.
    tilfredshet: { kind: "hubPage", hub: "marked", page: "tilfredshet" },
    undersokelser: { kind: "hubPage", hub: "marked", page: "undersokelser" },
    live: { kind: "hubPage", hub: "marked", page: "live" },
  },
  koblinger: {
    // Hver entry her speiler en id som faktisk emittes fra koblinger-sidebaren
    // (`koblingerNav` i `_shell.tsx`). Når brukeren klikker en sidebar-rad
    // sender NerveShell id-en gjennom `useAdminNavSelect`, som slår opp her
    // og setter URL-en. Når brukeren allerede er inne i KoblingerHub fanger
    // den lokale `NerveNavSelectProvider` id-en først og bytter intern tab
    // uten URL-endring.
    //
    // Task #705 + #714 — De interne fane-sluggene (`butikker`, `landings`,
    // `kanaler`, `import`, `webhooks`, `apinokler`, `synclog`,
    // `koblinger-helse-feil`) ligger IKKE her lenger fordi de ble fjernet
    // fra sidebaren i Task #705. Bookmarks som `/admin/koblinger/webhooks`
    // virker fortsatt — wouter-routen i `_routes.ts` mapper page-slugen
    // direkte til `KoblingerHub`, som leser slug fra URL-en og åpner riktig
    // fane. navBridge er kun i loop-en for sidebar-/palette-klikk, ikke for
    // direkte URL-navigasjon.
    oversikt: { kind: "hub", hub: "koblinger" },
    // Standalone-sider — ikke embedded som tabs i KoblingerHub.
    tracking: { kind: "hubPage", hub: "koblinger", page: "tracking" },
    feil: { kind: "hubPage", hub: "koblinger", page: "feil" },
    // Tjenester-oversikt (standalone-side, ikke embedded tab i KoblingerHub).
    tjenester: { kind: "hubPage", hub: "koblinger", page: "tjenester" },
    // Task #392 — dedikert GA4-oppkoblingsflate (standalone-side).
    ga4: { kind: "hubPage", hub: "koblinger", page: "ga4" },
    // Task #704 — Tracking-konfig-veiviser (standalone-side).
    "tracking-veiviser": { kind: "hubPage", hub: "koblinger", page: "tracking-veiviser" },
    // Task #260 — Webhook-replay-side. 3-segments-rute
    // /admin/koblinger/betalinger/replay rendrer WebhookReplay.
    "betalinger/replay": { kind: "hubPage", hub: "koblinger", page: "betalinger/replay" },
    // Task #730 — sidebar-lenker som tidligere ikke navigerte.
    // Regnskaps-system-konnektor (Task #228) er standalone-side.
    regnskap: { kind: "hubPage", hub: "koblinger", page: "regnskap" },
    // Task #1664 — Samlet Betalinger-side (4 faner). Sidebar-raden emitter
    // id `betalinger` som lander på Stripe-fanen (default). De gamle id-ene
    // stripe/vipps/klarna/betalinger/replay er beholdt nedenfor som dyp-
    // lenkings-aliaser slik at notifikasjoner og eksterne lenker fortsatt
    // åpner riktig fane direkte.
    betalinger: { kind: "hubPage", hub: "koblinger", page: "betalinger" },
    stripe: { kind: "hubPage", hub: "koblinger", page: "stripe" },
    vipps: { kind: "hubPage", hub: "koblinger", page: "vipps" },
    klarna: { kind: "hubPage", hub: "koblinger", page: "klarna" },
    "engine-tenants": { kind: "hubPage", hub: "koblinger", page: "engine-tenants" },
    integrasjoner: { kind: "hubPage", hub: "koblinger", page: "integrasjoner" },
  },
};

/**
 * Whitelist for `HUB_NAV_MAPS`-entries som *bevisst* står oppført selv om
 * ingen sidebar-/palette-bygger emitter id-en lenger. Brukes av
 * `__tests__/navBridge.dead-shortcuts.test.ts` (Task #1030) som ellers vil
 * feile på orphaned entries.
 *
 * Hver hub har sin egen whitelist. `_global` brukes for id-er som matches
 * uavhengig av currentNerveHub. Legg ALLTID til en kommentar som forklarer
 * hvorfor entry-en beholdes (f.eks. dyp-lenkings-alias fra en eldre URL,
 * eller en click-handler i en spesifikk komponent som ikke er en nav-bygger).
 */
export const NAV_BRIDGE_WHITELIST: Record<NerveHubKey | "_global", readonly string[]> = {
  _global: [
    // Hub-snarvei-rail (matrixcore-rail på sub-sider). Disse id-ene har
    // historisk vært emittet fra en sekundær venstrekolonne som speiler
    // top-hub-stripen. Beholdes som direkte alias slik at gamle bookmarks
    // og eksterne lenker fortsatt navigerer riktig hvis raden gjeninnføres.
    "hub-nett",
    "hub-innhold",
    "hub-marked",
    "hub-kobl",
    // "Tilbake til MatrixCore"-snarvei fra matrixcore-rail.
    "core",
  ],
  matrixcore: [
    // MatrixCore-startside hub-tiles. `MatrixCorePanel` ruter selve
    // tile-klikket via hub-strippen (`useNerveHubSelect`) i dag, men
    // bridge-mappingen beholdes for click-handlers/snarveier som fortsatt
    // emitter disse via `useNerveNavSelect(id, "matrixcore")`.
    "puls", "kunder", "abo", "plass", "studio",
  ],
  nettbutikk: [
    // `review` er et alias for `anm` (Anmeldelser) — beholdes som dyp-
    // lenkings-alias fra eldre URL-er og fra Innhold-hubens review-kø som
    // tidligere kunne navigere på tvers av hubs.
    "review",
    // Task #966 (IA-rydding) — under-faner som etter konsolidering bor
    // som tabs i parent-hubene istedet for egne sidebar-rader. URL-ene
    // virker fortsatt via /admin/nettbutikk/<slug> og bridge-mappingen
    // beholdes for click-handlers/snarveier som dyp-lenker direkte til
    // fanen (Abonnement-kampanjer/-planer, Refusjoner, Gavekort + saldo,
    // Bank-import-matching, Adferds-profiler/-signaturer, Innkjøps-ordrer,
    // Pris-import).
    "abo-kampanjer", "abo-planer",
    "ref",
    "gavekort", "gavekort-saldo",
    "regnskap-import",
    "fraud-profiles", "fraud-signatures",
    "innkjop", "pris-import",
    // Task #1661 — Faner under Lager / Abonnementer / Økonomi-detaljer.
    // Sidebar-radene er fjernet (eller erstattet med felles "Økonomi-
    // detaljer"-rad), men URL-ene består og bridge-mappingen brukes når
    // andre flater (HubTabs, drawers, palette-snarveier) navigerer direkte
    // til en under-fane.
    "tomt-snart",
    "rebestillings-invitasjoner",
    "avstemming", "tvister", "inkasso", "mva-land", "bnpl",
    // Task #2302 — Multi-channel salg + POS / retail.
    "salgskanaler", "pos-terminaler", "pos-kasse", "pos-kiosk",
  ],
  innhold: [
    // `ai` (AI-assistent / Innholds-AI) emittes ikke fra `innholdNav`
    // lenger etter at AI-flatene ble samlet i MatrixCore. Bridge-mappingen
    // beholdes som dyp-lenkings-alias for /admin/innhold/ai.
    "ai",
    // Task #1662 — `ko` og `review` er slått sammen til sidebar-rad
    // `produksjon` (med faner Kø/Review inne på siden). De gamle id-ene
    // emittes ikke lenger fra `innholdNav`, men bridge-mappingen beholdes
    // som dyp-lenkings-alias fra eldre URL-er, AI-insight-snarveier i
    // Artikler-siden (`goto("review")`) og bookmarks.
    "ko",
    "review",
    // Task #2098 — `tema` (Innhold → Tema) er slått sammen med
    // matrixcore/temaer til én flate. Sidebar-raden under Innhold er
    // fjernet, men bridge-mappingen beholdes som dyp-lenkings-alias slik
    // at gamle snarveier/bookmarks som peker på id-en `tema` fortsatt
    // routes til den unifiserte hubben med overrides-fanen aktiv.
    "tema",
  ],
  marked: [
    // Plattform-snarveier til KoblingerHub. `meta`/`google`/`tiktok`
    // emittes ikke fra `markedNav` lenger, men fra annonse-kort i
    // marked-flatene (KampanjeDetalj, MarkedsPlassen) som routerer videre
    // til riktig kobling med kontekst-paramene `hub=marked&source=…`.
    "meta", "google", "tiktok",
  ],
  koblinger: [
    // Task #1664 — Etter samlingen av Stripe/Vipps/Klarna/Webhook-replay
    // til én "Betalinger"-rad emittes ikke disse id-ene fra sidebaren
    // lenger. Bridge-mappingen beholdes som dyp-lenkings-aliaser slik at
    // varsel-/dashbord-snarveier som ber om en bestemt fane fortsatt
    // navigerer riktig (URL-en `/admin/koblinger/{stripe|vipps|klarna|
    // betalinger/replay}` resolverer til Betalinger-wrapperen som velger
    // fane fra pathname).
    "stripe", "vipps", "klarna", "betalinger/replay",
  ],
  // Task #2965 — Prosjekter & Oppgaver fundament.
  prosjekter: ["start", "mine", "detalj"],
};

function lookupNavTarget(id: string, currentNerveHub?: NerveHubKey): NavTarget | undefined {
  if (currentNerveHub) {
    const hubMap = HUB_NAV_MAPS[currentNerveHub];
    if (hubMap && id in hubMap) return hubMap[id];
  }
  return HUB_NAV_MAPS._global[id];
}

function buildHubPagePath(
  hub: HubSlug,
  page: string,
  params?: Record<string, string>,
): string {
  const query = params ? "?" + new URLSearchParams(params).toString() : "";
  return `/admin/${hub}/${page}${query}`;
}

function buildHubPath(hub: HubSlug, params?: Record<string, string>): string {
  const query = params ? "?" + new URLSearchParams(params).toString() : "";
  return `/admin/${hub}${query}`;
}

function buildComponentPath(component: string, params?: Record<string, string>): string {
  const query = params ? "?" + new URLSearchParams(params).toString() : "";
  return `/admin/p/${component}${query}`;
}

function applyOverlayParam(param: string, value: string) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set(param, value);
  window.history.pushState(
    { __overlayOwned: param },
    "",
    url.pathname + url.search + url.hash,
  );
  // useOverlayParam-hook lytter på popstate — trigger en syntetisk event
  // slik at drawer-host åpnes umiddelbart.
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function useAdminNavSelect() {
  const [, setLocation] = useLocation();
  return useCallback(
    (id: string, currentNerveHub?: NerveHubKey) => {
      const target = lookupNavTarget(id, currentNerveHub);
      if (!target) return;
      switch (target.kind) {
        case "root":
          setLocation("/admin");
          return;
        case "hub":
          setLocation(buildHubPath(target.hub, target.params));
          return;
        case "hubPage":
          setLocation(buildHubPagePath(target.hub, target.page, target.params));
          return;
        case "component":
          setLocation(buildComponentPath(target.component, target.params));
          return;
        case "overlayParam":
          applyOverlayParam(target.param, target.value);
          return;
      }
    },
    [setLocation],
  );
}

// Hub-strip i toppen av NerveShell: matrixcore / nettbutikk / innhold / marked / koblinger.
// Hver klikk navigerer til den respektive hub-startsiden (`/admin/<hub>`) —
// matrixcore er root (`/admin`).
const HUB_STRIP_PATH: Record<NerveHubKey, string> = {
  matrixcore: "/admin",
  nettbutikk: "/admin/nettbutikk",
  innhold: "/admin/innhold",
  marked: "/admin/marked",
  koblinger: "/admin/koblinger",
  prosjekter: "/admin/prosjekter",
};

export function useAdminHubStripSelect() {
  const [, setLocation] = useLocation();
  return useCallback(
    (hub: NerveHubKey) => {
      const path = HUB_STRIP_PATH[hub];
      if (path) setLocation(path);
    },
    [setLocation],
  );
}

// Kommando-paletten (cmd+k): handlinger og kunde-snarveier.
// `a-kampanje` ruter til marked-huben med ?wizard=kampanje, slik at
// MarkedsPlassen åpner wizard inline ved montering (single entry-point).
const PALETTE_ACTION_FALLBACK: Record<string, string> = {
  "a-ordre": "NyOrdreModal",
  "a-artikkel": "ArtikkelEditorFullskjerm",
};

export function useAdminPaletteSelect() {
  const [, setLocation] = useLocation();
  const hubStripSelect = useAdminHubStripSelect();
  return useCallback(
    (item: PaletteItem) => {
      // Task #802 — dynamiske treff fra `useGlobalSearch` (ordre/artikkel)
      // har en ferdig URL. Ruter direkte slik at vi slipper kind-spesifikk
      // fallback-logikk for hver nye type.
      if (item.href) {
        setLocation(item.href);
        return;
      }
      // "page" med hub: rut via samme hub-strip-mapping for konsistens
      if (item.kind === "page" && item.hub) {
        hubStripSelect(item.hub);
        return;
      }
      if (item.kind === "action") {
        if (item.id === "a-kampanje") {
          // Marked-hub + ?wizard=kampanje → MarkedsPlassen åpner wizard inline.
          setLocation("/admin/marked?wizard=kampanje");
          return;
        }
        if (item.id === "a-kobling") {
          setLocation("/admin/koblinger");
          return;
        }
        const component = PALETTE_ACTION_FALLBACK[item.id];
        if (component) {
          // Forsøk hub-rute først; fall tilbake til /admin/p/<component> når
          // komponenten ikke er en registrert hub-side (modaler, full-screen
          // verktøy o.l.).
          const canonical = findCanonicalRoute(component);
          setLocation(
            canonical
              ? buildHubPagePath(canonical.hub, canonical.page)
              : buildComponentPath(component),
          );
        }
        return;
      }
      // "customer": gå til Kunde-verkstedet (liste-siden). customerId sendes
      // som query-param `customer` slik at KundeVerkstedet kan auto-åpne
      // Kunde360-drawer for valgt kunde. Tidligere åpnet vi en standalone
      // KundeDetalj-side, men den er erstattet av Kunde360Drawer som drawer.
      if (item.kind === "customer") {
        const params = item.customerId ? { customer: item.customerId } : undefined;
        setLocation(buildHubPagePath("nettbutikk", "kunder", params));
        return;
      }
    },
    [hubStripSelect, setLocation],
  );
}
