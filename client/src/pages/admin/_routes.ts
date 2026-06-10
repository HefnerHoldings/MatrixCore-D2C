// Admin route registry — maps URL slugs (`/admin/:hub/:page`) to component
// names in `client/src/pages/admin/_shell/`. The shell + hub-strip + sidebar
// is rendered by NerveShell inside each component, so the router just needs
// to pick the right top-level component.
//
// Each hub has a `start` (rendered when only `/admin/:hub` is in the URL) and
// a `pages` map keyed by URL slug. Slugs are intentionally short, lowercase
// and Norwegian where possible — they form public-facing URLs.

export type HubSlug =
  | "matrixcore"
  | "nettbutikk"
  | "innhold"
  | "marked"
  | "koblinger"
  | "prosjekter";

export interface HubRouteDef {
  /** Component name (in `_shell/`) rendered when only `/admin/:hub` is hit. */
  start: string;
  /** Map of `:page` slug → component name in `_shell/`. */
  pages: Record<string, string>;
}

export const HUB_ROUTES: Record<HubSlug, HubRouteDef> = {
  matrixcore: {
    start: "HjemskjermRouter",
    pages: {
      start: "HjemskjermRouter",
      "hjemskjerm-oppsett": "HjemskjermOppsett",
      "matrixcore-panel": "MatrixCorePanel",
      // Modul-katalog: full oversikt over alle moduler og funksjoner i
      // bygget — innebygde flater og eksterne integrasjoner.
      moduler: "Moduler",
      sok: "GlobalSok",
      varsler: "Varsler",
      aktivitet: "Aktivitet",
      ai: "AiAssistent",
      rapport: "RapportBygger",
      auto: "Automatiseringer",
      // Task #636 — visuell flow-bygger med ekte runtime via /api/admin/automation/*
      autobygger: "AutomatiseringsBygger",
      "org-profil": "OrgProfil",
      "dom-lok": "DomenerLokaler",
      // Task #2558 — Domeneleverandører (Domeneshop, Cloudflare, GoDaddy ++)
      "domene-providere": "Domeneleverandorer",
      "fakt-abo": "FakturaAbo",
      sso: "SsoKonfig",
      team: "TeamRoller",
      "ai-pol": "AiPolicies",
      // Task #843 — AI-prompts redaktør (versjonering + rollback + stats).
      "ai-prompts": "AiPrompts",
      // Task #2295 — BaaS utvikler-konsoll (API-nøkler, webhooks,
      // leveringer + replay, audit, 24t-stats). Lenker til /api/v1/docs.
      utvikler: "UtviklerKonsoll",
      audit: "AuditLogg",
      // Task #797 — Strukturert tilgangs-logg (avviste forsøk + sensitive operasjoner).
      "tilgang-logg": "TilgangsLogg",
      // Task #2616 — Auto-refusjons-revisjon for booking/billett.
      "auto-refusjoner": "AutoRefusjoner",
      // Task #752 — Agentic-handel via MCP (eksperiment). Onboarding av
      // eksterne AI-klienter (ChatGPT/Copilot/Gemini) + audit-logg av
      // hvert verktøy-kall mot /mcp.
      "mcp-klienter": "McpKlienter",
      innst: "Innstillinger",
      epostmaler: "EpostMalerSide",
      // Task #633 — SMS-mal-overstyringer (mirror av EpostMalerSide).
      "sms-maler": "SmsMalerSide",
      setup: "Setup",
      virksomhet: "VirksomhetHub",
      // Backwards compatibility for deep links
      fronts: "VirksomhetHub",
      // Task #638 — Temaer (Hello-Front-mal, kontrakt-sjekk og demo-data-rens).
      temaer: "Temaer",
      // Task #480 — Network-admin (super-admin oversikt over alle fronter)
      network: "NetworkAdmin",
      // Task #486 — SaaS-økonomi: tenant-fakturering, ressursforbruk, rate-limit
      "plattform-fakturering": "PlattformFakturering",
      // Regnskaps-rapporter (Task #228)
      "regnskap-rapport": "RegnskapsRapport",
      // Task #2493 — Tax-engine for utland: OSS-rapporter, CN22/CN23, og
      // per-land provider-konfig (built-in / Avalara / TaxJar).
      "skatte-rapporter": "SkatteRapporter",
      "skatt-konfig": "TaxKonfig",
      // Driftskø — operativ kø av jobber (Task #429)
      driftsko: "Driftsko",
      // Task #3097 — Lansering-klar sjekkliste: sentral oversikt over
      // prod-krav (env-vars, webhook-secrets, RLS, CORS, push, admin-
      // passord) med grønn/gul/rød status + Markdown-eksport for
      // go-live-møte.
      "lansering-sjekk": "LanseringSjekk",
      // Task #3064 — Drift-innboks: alle drift-/system-varsler i admin med
      // per-bruker varsel-preferanser og superadmin cross-tenant-view.
      "drift-innboks": "DriftInnboks",
      // Task #3090 — Dedikert side for per-bruker varsel-preferanser
      // (inbox/e-post/push pr. kategori, quiet hours, critical-override).
      "varsel-preferanser": "VarselPreferanser",
      // Task #1090 — Felles oversikt over alle butikk-import-jobber på
      // tvers av fronter (drift-konsoll). Erstatter behovet for å åpne
      // hver front-wizard når en re-import feiler.
      "store-imports": "StoreImports",
      // Task #753 — Vipps Checkout → Kustom-migrasjon (helsesjekk + roll-back-bryter per front).
      "checkout-migrasjon": "CheckoutMigrasjon",
      // Task #484 — Visuell workflow-builder (iPaaS-motor)
      workflows:             "Workflows",
      "workflows-bygger":    "WorkflowBygger",
      "workflows-kjoringer": "WorkflowKjoringer",
      // Drift-konsoll (Task #454)
      "feature-flags":     "FeatureFlags",
      "status-incidenter": "StatusIncidenter",
      jobber:              "Jobber",
      // Task #716 — Natt-rapport-historikk (les daglige rapporter i ettertid).
      nattrapporter:       "NattRapporter",
      // Task #823 — Inntekts-prognose 30/60/90 dager med konfidens-bånd + AI-tolkning.
      "inntekts-prognose": "InntektsPrognose",
      // Task #487 — Per-front feature toggling (storefront-features).
      "funksjoner-per-front": "FunksjonerPerFront",
      // Task #783 — Funksjons-bryter 2.0: enhetlig (storefront + admin) side med 3 faner.
      funksjoner: "Funksjoner",
      // Task #774 — Designer-Oversikt: per-front design-fremdrift med
      // sjekkliste over manglende blokker og direkte lenker til mockup-
      // sandbox-preview.
      "designer-oversikt": "DesignerOversikt",
      // Task #575 — Drift-konfig for storefront-deployment (admin-URL,
      // front-slug, dist-dir) — endres fra UI uten SSH.
      "storefront-deploy": "StorefrontDeploy",
      // Task #780 — Admin styrer per-front design-slot-innhold (tittel/tekst/CTA).
      "design-slot-innhold": "DesignSlotInnhold",
      // Task #821 — Multi-valuta og multi-locale per front.
      "valuta-sprak": "ValutaSprak",
      backup:              "Backup",
      // Task #1060 — In-memory cache-statistikk (rating-aggregat).
      "cache-stats":       "CacheStatistikk",
      // Task #2489 — Observability + cost-attribution.
      "kost-forbruk":      "KostOgForbruk",
      "tenant-feil":       "TenantFeil",
      "perf-budsjett":     "PerformanceBudsjett",
      // Task #2758 — Admin-intern visning av status-page (uptime + hendelser).
      "status-side":       "StatusSide",
      // Task #590 — Siste skrivefeil fra storefront-v1 (checkout/submit,
      // consent, reviews) for on-call uten log-aggregator.
      "storefront-v1-failures": "StorefrontV1Failures",
      "innboks-makroer":   "InnboksMakroer",
      kunnskapsbase:       "Kunnskapsbase",
      // Task #449 — GDPR-saker (DSAR) kø
      gdpr: "GdprSaker",
      // Task #2755 — Modul J: Compliance-hub (WCAG + DPA + residency).
      compliance: "Compliance",
      // Task #149 — WaaS Hosting Management
      "waas-hosting": "HostingManager",
      // Epic 5 — Eksterne Markedsplasser
      "markedsplasser": "MarketplaceHub",
      // Epic 7 — AI Website Builder
      "ai-builder": "AiWebsiteBuilder",
      "waas-builder": "WaasBuilder",
      // Task #607 — Brandbook synlig som nav-item under MatrixCore.
      // Task #609 — Flyttet til ny "MERKEVARE"-seksjon, sammen med to
      // søsken-flater (AI-stemme og Annonse-DNA) som samles i én kontekst-
      // flate. Wrapperne i `_shell/` pakker hver av sidene i NerveShell og
      // legger på felles forklarings-banner + krysslenker.
      brandbook: "Brandbook",
      "ai-stemme": "AiStemme",
      "annonse-dna": "AnnonseDna",
      // Task #2299 — Medlemskap & paid community (tiers, gated content,
      // sertifikater, community-bro, donor-modul med skattefradrag).
      medlemskap: "MembershipHub",
      // Task #2764 — Modul N: App marketplace + extensions. Gated bak
      // APP_MARKETPLACE_ENABLED per docs/architecture/22-app-marketplace-policy.md.
      "app-marketplace": "AppMarketplace",
    },
  },
  nettbutikk: {
    start: "EcomKommandoSentral",
    pages: {
      puls: "EcomKommandoSentral",
      // Task #784 — Smart inbox-AI med filtre på alvorsgrad/type.
      // Task #1894 — IA-konsolidering: smart-inboks-slugen rutes nå til
      // KundeserviceInnboks der signalene vises som «Smart innsikt»-tab.
      // Selve InboxAlt-komponenten beholdes for embedding (samme innhold).
      "smart-inboks": "KundeserviceInnboks",
      ordre: "Ordre",
      // Task #451 — salgsmotor
      tilbud: "Tilbud",
      // Task #2412 — Prislister-siden er fjernet (legacy `price_lists`-
      // tabellene er droppet). Bruk unified-pricing-flyten i stedet.
      // Task #2372 — Lønnsomhetsmotor Fase 1.
      "pris-kalkulator": "PrisKalkulator",
      "pe-kost-komponenter": "PeKostKomponenter",
      "pe-frakt": "PeFrakt",
      "pe-psp": "PePsp",
      "pe-regler": "PeRegler",
      // Task #2373 — Lønnsomhetsmotor Fase 2: faktisk margin per ordre.
      "lonnsomhet-rapport": "LonnsomhetRapport",
      // Task #3015 — Lønnsomhets-konsoll: blended attribution, SKU-profitt,
      // cohort-LTV, AI-insights, alarm-regler.
      "lonnsomhets-konsoll": "LonnsomhetsKonsoll",
      // Task #2374 — Lønnsomhetsmotor Fase 3: LTV-segmenter.
      "ltv-segmenter": "LtvSegments",
      b2b: "B2B",
      // Task #2492 — Marketplace / multi-vendor MVP-1.
      marketplace: "Marketplace",
      "mva-land": "MvaLand",
      ref: "Refusjoner",
      svindel: "SvindelSenter",
      rabatt: "Rabatter",
      // Task #1966 — Batch-generering + LTV-rapport (R-4).
      "rabatt-batch": "RabattBatch",
      "rabatt-ltv": "RabattLtvRapport",
      gavekort: "Gavekort",
      // Task #841 — Multi-front gavekort-saldo (separat fra design-katalogen).
      "gavekort-saldo": "GavekortAdministrasjon",
      // Task #946 — Eier-styrt påminnelses-tekst og terskler for utløpende gavekort.
      "gavekort-paminnelser": "GavekortPaminnelser",
      prod: "Produkter",
      // Task #2296 — PIM master + DAM-bibliotek + signerte produkt-feeds.
      "produkt-master": "ProduktMaster",
      "produkt-bibliotek": "ProduktBibliotek",
      "produkt-feeds": "ProduktFeeds",
      // Task #2302 — Multi-channel salg + POS.
      kanaler: "SalgskanalerHub",
      kanal: "KanalDetalj",
      "pos-terminaler": "PosTerminaler",
      "pos-kasse": "PosKasse",
      "pos-kiosk": "PosKiosk",
      lager: "Lager",
      // Task #450 — innkjøps-ordrer mot leverandør.
      innkjop: "Innkjopsordrer",
      // Task #450 — Excel-basert bulk-pris-import med diff-preview.
      "pris-import": "PrisImport",
      // Task #450 — bundle/kit-administrasjon.
      bundles: "Bundles",
      // Task #1976 — Bundles B-3: kannibaliserings-rapport + funnel-attribusjon.
      // Composite slug så URL-en blir /admin/nettbutikk/bundles/innsikt
      // (samme mønster som betalinger/replay).
      "bundles/innsikt": "BundlesInnsikt",
      anm: "Anmeldelser",
      // Task #937 — Søke-analyse: topp-spørringer, CTR og no-click-spørringer.
      sokeanalyse: "Sokeanalyse",
      // Task #2444 (G.MVP-1) — Typesense-indeks-status pr. tenant + manuell rebuild.
      "sok-status": "SokIndeksStatus",
      kunder: "KundeVerkstedet",
      // Task #607 — "Segmenter" i sidebar (Nettbutikk → KUNDER) er ikke
      // lenger en død lenke; den åpner SegmentBygger-overlay-en.
      seg: "SegmentBygger",
      abo: "AbonnementsMotoren",
      // Task #3142 — MRR-dashboard med Activation/Expansion/Contraction.
      "abo-mrr": "MrrDashboard",
      // Task #3144 — Revenue Action Queue + Customer Health Overview.
      "revenue-senter": "RevenueSenter",
      "abo-kampanjer": "Abokampanjer",
      // Task #386 — plan-editor for abonnementer
      "abo-planer": "Abonnementsplaner",
      // Task #M-3 — Maler (subscription_plan_templates) + multi-abo-rabatt-regler
      "abo-maler": "Abomaler",
      innboks: "KundeserviceInnboks",
      rma: "Returbehandling",
      // Task #2005 (RR-3) — tilstandskontroll og kreditering-gate.
      "rma/inspeksjon": "ReturInspeksjon",
      // Task #2007 (RR-5) — Returrate-rapport per type/årsak/front.
      "rma/innsikt": "Returrate",
      loyal: "Lojalitetsprogram",
      // Dedikert salgs-rapport-side for nettbutikker (erstatter generisk
      // rapport-bygger her). Bygger-en er fortsatt tilgjengelig via
      // matrixcore-huben for tilpassede rapporter på tvers av hubs.
      rapport: "NettbutikkRapport",
      fakturaer: "Fakturaer",
      regnskap: "Regnskap",
      // Task #227 (T6) — review-kø, manuell bank-matching, inkasso-oversikt
      review: "ReviewKo",
      "regnskap-import": "BankImportMatching",
      // Task #447 — finans-avstemming og tviste-innboks
      avstemming: "Avstemming",
      tvister: "Tvister",
      inkasso: "InkassoOversikt",
      // Task #225 — checkout-/svindel-/SMS-policy-innstillinger
      "innst": "NettbutikkInnstillinger",
      // Task #301 — adferdsmotor (composite fraud-profiles + signaturer)
      "fraud-profiles": "FraudProfiles",
      "fraud-signatures": "FraudSignatures",
      // Task #822 — BNPL: Klarna pay_later/pay_over_time + Vipps Senere stub.
      bnpl: "DelbetalingOgSenere",
      "tomt-snart": "TomtSnart",
      // Task #808 — Re-bestillings-invitasjoner: admin-oversikt + manuell utsending.
      "rebestillings-invitasjoner": "RebestillingsInvitasjoner",
      // Task #1661 — Konsolidert ØKONOMI-rad. Sidebar-id-en
      // "okonomi-detaljer" rendres her som Avstemming (default-fanen);
      // OKONOMI_HUB_TABS i HubTabs.tsx bytter til søsken-sidene
      // (Tvister, Inkasso, MVA per land, Delbetaling og senere) som
      // beholder sine egne URL-er.
      "okonomi-detaljer": "Avstemming",
      // Task #2298 — Booking + events.
      "booking-kalender": "BookingKalender",
      "booking-tjenester": "BookingTjenester",
      "booking-no-show": "BookingNoShow",
      // Task #2765 — Ansatte kobler egen Google/Outlook-kalender.
      "booking-kalender-sync": "BookingKalenderSync",
      // Task #2790 — Kjøkken-skjerm med forhåndsbestilte retter pr ankomst-tid.
      "restaurant-kjokken": "RestaurantKjokken",
      events: "Events",
      "event-scan": "EventScan",
      // Task #2491 — Mobile-app-backend MVP-1.
      "mobil-app": "MobilApp",
      // Task #2445 — Helpdesk MVP-1.
      "helpdesk-innboks": "HelpdeskInnboks",
      "helpdesk-makroer": "HelpdeskMakroer",
      "helpdesk-sla": "HelpdeskSla",
      "helpdesk-apningstider": "HelpdeskApningstider",
      // Task #2466 — Knowledge-base for Orb + agent-replies.
      "helpdesk-kb": "HelpdeskKb",
      // Task #2501 — Helpdesk-utvidelse: rapporter + eskaleringer.
      "helpdesk-rapporter": "HelpdeskRapporter",
      "helpdesk-eskaleringer": "HelpdeskEskaleringer",
      // Task #3016 — AI-helpdesk-agent (deflection-dashboard + HITL-kø).
      "helpdesk-agent": "HelpdeskAgent",
      "helpdesk-agent-hitl": "HelpdeskAgentHitl",
      // Task #3067 — Drift-trend for AI-helpdesk-agentens eval-suite.
      "helpdesk-agent-drift": "HelpdeskAgentDriftTrend",
    },
  },
  innhold: {
    start: "InnholdsStudio",
    pages: {
      studio: "InnholdsStudio",
      art: "Artikler",
      sider: "Sider",
      lp: "LandingsBygger",
      // Task #1554 — Samlet superadmin-flate for "for lite data"-terskelen
      // i LandingsBygger-signifikansen. Viser global + alle per-front-
      // overstyringer i én tabell, slik at superadmin kan endre/slette
      // dem uten å bytte sesjons-front.
      "signifikans-terskler": "SignifikansTerskler",
      // Task #1592 — Admin-flate for retention-konfig til den nattlige
      // `lp_daily_prune`-jobben. Drift kan justere hvor lenge dag-data i
      // `campaign_page_segment_views_daily` tas vare på + se siste-kjøring.
      "lp-dag-retensjon": "LpDagRetensjon",
      // Task #1719 — Admin-flate for retention-konfig til den nattlige
      // `storefront_product_events_prune`-jobben. Drift kan justere hvor
      // lenge `storefront_product_events`-rader tas vare på + se siste-
      // kjøring.
      "storefront-events-retensjon": "StorefrontEventsRetensjon",
      // Task #2216 — Admin-flate for retention-konfig til den nattlige
      // `ai_suggestion_latency_prune`-jobben. Drift kan justere hvor
      // lenge `ai_suggestion_latency_samples` tas vare på, se siste-
      // kjøring og fanger stale jobb via banner.
      "ai-latency-retensjon": "AiLatencyRetensjon",
      // Task #2227 — Drifts-flate for den nattlige
      // `video_review_uploads_cleanup`-jobben (Task #2222). Last-run +
      // stale-watch + manuell trigger; ingen retention-editor (kun env).
      "video-cleanup-status": "VideoCleanupStatus",
      // Task #2233 — Drifts-flate for den nattlige
      // `upload_image_orphans_cleanup`-jobben (Task #2228 / #2230).
      // Last-run + 30-dagers stacked-bar pr. kilde + anomali-varsel
      // (3× 7-dagers snitt) + manuell trigger.
      "upload-image-orphans-cleanup": "UploadImageOrphansCleanup",
      // Task #2610 — Drifts-flate for den nattlige
      // `studio_legacy_videos_cleanup`-jobben (Task #2609). Last-run +
      // stale-watch + manuell trigger; ingen kilde-fordeling.
      "studio-legacy-videos-cleanup": "StudioLegacyVideosCleanup",
      // Task #482 — Tema- og blokk-system per front.
      // Task #2098 — Tema-overrides og Hello-Front-håndtering er slått
      // sammen til én flate under MatrixCore → Temaer. Slugen bevares
      // som backstop slik at deep-links ikke 404-er; AdminHubSubPage i
      // `Page.tsx` redirect-er faktisk URL-en til den unifiserte hubben
      // med overrides-fanen aktiv.
      tema: "Temaer",
      blokker: "BlokkBibliotek",
      // Task #776 — Blokk-galleri: sentralt galleri over alle preview-
      // ruter (blokk-skall + side-varianter) fra mockup-sandkassen, med
      // søk/filter/status, utenfor selve mockup-sandbox-iframen.
      // Slug bevisst forskjellig fra `designer-oversikt` (Task #774, som
      // bor under matrixcore-hubben og viser per-front design-fremdrift).
      "blokk-galleri": "BlokkGalleri",
      prod: "Artikler",
      media: "Mediebibliotek",
      // Task #2751 — DAM rights-administrasjon (lisens-type, innehaver,
      // utløp, 30d-varsel, auto-skjult ved utløp). Backend i
      // server/services/dam/asset-license.ts + scheduler.
      "dam-lisens": "DamLisens",
      ko: "Artikler",
      review: "Artikler",
      auto: "InnholdsAutomatikk",
      // Task #639 — Aggregert dashboard for novelty- og widget-kvalitet
      kvalitet: "KvalitetsDashboard",
      radar: "SeoRadar",
      // Task #1589 — bulk-rediger alt-tekster på tvers av hele produkt-
      // katalogen (egen SEO-verktøyside med inline-lagring).
      "alt-tekst": "AltTekstKatalog",
      kalender: "Publiseringsplan",
      abtest: "AbTestOppsetter",
      rapport: "RapportBygger",
      ai: "AiAssistent",
      // Fullskjerm-modus av artikkel-editoren. Brukes både som inline overlay
      // fra Artikler-listen og som canonical mål for "Ny artikkel"-handlingen
      // i kommando-paletten (PALETTE_ACTION_FALLBACK).
      editor: "ArtikkelEditorFullskjerm",
      // Task #449 — CMP-redaktør (Cookie-banner)
      cmp: "CookieBannerEditor",
      // Task #882 — Admin-redaktør for storefront-i18n-strenger per (front, locale, key).
      sprak: "Sprak",
    },
  },
  marked: {
    start: "MarkedsPlassen",
    pages: {
      plass: "MarkedsPlassen",
      attr: "Attribusjon",
      // Task #1160 — SEO & LLM Trafikk-til-Konvertering-rapport.
      // Samler SEO-trafikk + LLM-henvisninger og kobler dem mot ordrer
      // slik at vi ser hvilke AI-plattformer og artikler som faktisk
      // konverterer til salg.
      "trafikk-konvertering": "TrafikkKonvertering",
      kamp: "MarkedsPlassen",
      ann: "Annonser",
      malg: "Malgrupper",
      studio: "AdCreativeStudio",
      // Task #389 — render-kø-side for ad creative team. Viser alle
      // jobber fra `video_render_jobs` med live polling, retry og cancel.
      "studio-ko": "StudioRenderKo",
      kalender: "Publiseringsplan",
      // Task #2114 — Konsolidert "Meldings-flyter"-side (e-post/SMS/push)
      // som leser `marketing_flows` med channel-filter. Eldre slugs
      // (epost/sms/push) blir redirect til /admin/marked/meldinger?channel=…
      // av MeldingsFlyter selv (preserve back-link kompat).
      meldinger: "MeldingsFlyter",
      epost: "MeldingsFlyter",
      sms: "MeldingsFlyter",
      // Task #452 — flow-bygger åpnes for redigering ved ?id=…
      "epost-bygger": "EpostFlowBygger",
      // Task #452 — Push-kanal (web push + PWA).
      push: "MeldingsFlyter",
      // Task #452 — Cross-channel-utsendelser (push + e-post + SMS).
      kryss: "CrossChannel",
      mal: "MalBibliotek",
      rapport: "RapportBygger",
      // Task #395 — E-post-utboks (queue/bounce/retry).
      utboks: "EpostOutbox",
      // Task #453 — affiliate-administrasjon (kommisjoner, utbetalinger).
      affiliates: "Affiliates",
      // Task #820 — Live-shopping med ett-klikks-kjøp.
      live: "LiveShopping",
      // Quiz-konverterings-trakt-rapport (utstedt → sendt → innløst per
      // quiz). Krever feature `quiz_conversion_funnel`. Bor i Marked-
      // hubben fordi tilbud + kampanje-konverteringer hører hjemme her.
      "quiz-trakt": "QuizTrakt",
      // Undersøkelse-bygger (visuell node-graf) og
      // listevisning. Begge slugene mapper til samme komponent som
      // håndterer både liste og editor (?id=…).
      undersokelser: "UndersokelseBygger",
      "undersokelse-bygger": "UndersokelseBygger",
      // Task #852 — status og resultat for tilfredshets-undersøkelser
      // (Ditt Selskap): per-uke invitasjoner, påminnelser, svar og
      // før/etter-påminnelse-fordeling. Filtrert på aktiv front.
      "und-status": "UndersokelseStatus",
      // Admin-godkjennings-kø for survey-tilbud (UGC + intervju).
      "godkjennings-ko": "GodkjenningsKo",
      // Task #851 — Tilfredshets-undersøkelse 2026 dashbord (NPS,
      // snitt per kategori, fritekst-feed, tilbuds-konvertering, CSV).
      tilfredshet: "TilfredshetsUndersokelse",
      // Task #846 — Tilfredshets-rapport: per-survey KPI/sentiment/A/B + drill-down + eksport.
      "tilfredshets-rapport": "TilfredshetsRapport",
      // Task #2300 — CDP MVP: unified profil-søk + segmenter med live-tellere.
      "cdp-profiler": "CdpProfilSok",
      "cdp-segmenter": "CdpSegmenter",
      // Task #2305 — CDP V2: destinasjoner (reverse-ETL) + prediksjoner (modell-helse).
      "cdp-destinasjoner": "CdpDestinasjoner",
      "cdp-prediksjoner": "CdpPrediksjoner",
      // Task #2440 — CDP MVP-1: live event-stream for "siste N events"-tail.
      "cdp-eventstream": "CdpEventStream",
      // Task #2500 — CDP-utvidelse: probabilistisk identity-merge-kø.
      "cdp-identitet": "CdpIdentitetsKandidater",
      // Task #3033 — Single-pixel-konsoll per front (script-snippet,
      // tracking-modus, server-destinasjons-status, test-fyring).
      "tracking-konsoll": "TrackingKonsoll",
    },
  },
  koblinger: {
    start: "KoblingerHub",
    pages: {
      oversikt: "KoblingerHub",
      butikker: "KoblingerHub",
      landings: "KoblingerHub",
      kanaler: "KoblingerHub",
      import: "KoblingerHub",
      webhooks: "KoblingerHub",
      apinokler: "KoblingerHub",
      synclog: "KoblingerHub",
      tracking: "SporingsSnippets",
      feil: "Feilrapport",
      // Task #393 — sidebar-snarvei "Helse-feil" landes på Koblinger-hub-en
      // (oversikt) der hver kilde-rad får en HealthDot + "Test kobling nå".
      "koblinger-helse-feil": "KoblingerHub",
      "psp-hendelser": "KoblingerHub",
      kilde: "KildeDetalj",
      // Regnskaps-system-konnektorer (Task #228)
      regnskap: "RegnskapsKonnektor",
      // Task #1664 — Betalingsleverandører er samlet til én Betalinger-side
      // med 4 faner (Stripe / Vipps / Klarna / Webhook-replay). Slug-ene
      // beholdes som dyp-lenker til respektiv fane; alle resolverer til
      // Betalinger-wrapperen som velger fane fra URL-pathname.
      betalinger: "Betalinger",
      stripe: "Betalinger",
      vipps: "Betalinger",
      klarna: "Betalinger",
      // Samlet tjeneste-oversikt: SMS, e-post, AI, lagring, betalinger
      tjenester: "Tjenester",
      // Task #392 — dedikert GA4-oppkoblingsflate (OAuth, property, sync)
      ga4: "Ga4Konfig",
      // Task #260 — webhook-replay-side. Bruker en `:page/:step`-slug
      // (`betalinger/replay`) slik at URL-en ligger under
      // /admin/koblinger/betalinger/replay som spec'et i tasken.
      // Task #1664 — Replay er nå en fane under Betalinger-siden.
      "betalinger/replay": "Betalinger",
      // Task #391 — admin-UI for engine-tenants (nøkkelrotasjon, rate-
      // limit, allowed-origins, scoring-vekter).
      "engine-tenants": "EngineTenants",
      // Task #481 — universelt connector-fundament (BaseConnector +
      // SecretStore + webhook-ingestor + mapping-editor).
      integrasjoner: "Integrasjoner",
      // Task #704 — "Skru på tracking"-veiviser (Meta CAPI, GA4, VAPID,
      // PostNord/Bring) med live-status og "Test nå"-handlere.
      "tracking-veiviser": "TrackingVeiviser",
      // Task #1536 — Innsikt + tuning for auto-pause-prompten i
      // CrossFrontSyncIndicator (telemetri-frekvens og terskler).
      "auto-pause-innsikt": "CrossFrontAutoPauseInnsikt",
      // Task #1498 — Liste over kopier som auto-sync har hoppet over
      // (typisk fordi kopien er manuelt redigert siden forrige push).
      "auto-sync-hoppet-over": "CrossFrontAutoSkipped",
    },
  },
  // Task #2965 — Prosjekter & Oppgaver fundament. To undersider:
  //   /admin/prosjekter        → Prosjekter (liste + ny-modal)
  //   /admin/prosjekter/mine   → Mine oppgaver (personlig To-Do)
  //   /admin/prosjekter/p/:id  → Prosjekt-detalj-stub (queryparam `p`)
  prosjekter: {
    start: "ProsjekterListe",
    pages: {
      start: "ProsjekterListe",
      mine: "MineOppgaver",
      detalj: "ProsjektDetalj",
      // Task #2967 — PM-agent: innboks, agent-registry, møte-notater.
      innboks: "Innboks",
      agenter: "Agenter",
      "mote-notater": "MoteNotater",
    },
  },
};

export const HUB_SLUGS: ReadonlyArray<HubSlug> = [
  "matrixcore",
  "nettbutikk",
  "innhold",
  "marked",
  "koblinger",
  "prosjekter",
];

export function isHubSlug(value: string | null | undefined): value is HubSlug {
  return (
    value === "matrixcore" ||
    value === "nettbutikk" ||
    value === "innhold" ||
    value === "marked" ||
    value === "koblinger" ||
    value === "prosjekter"
  );
}

export function resolveAdminRoute(
  hub: string | null | undefined,
  page: string | null | undefined,
): string | null {
  if (!hub || !isHubSlug(hub)) return null;
  const def = HUB_ROUTES[hub];
  if (!page) return def.start;
  return def.pages[page] ?? null;
}

/**
 * Reverse-lookup: given a component name (and optional hub hint when the
 * same component appears in multiple hubs), return its canonical hub-page
 * coordinates. Returns null when the component isn't reachable through any
 * hub — callers should fall back to `/admin/p/<component>`.
 *
 * The hub hint is consulted first so that components shared across hubs
 * (e.g. `RapportBygger`, `Publiseringsplan`) resolve to the URL that keeps
 * the user inside their current hub context.
 */
export function findCanonicalRoute(
  componentName: string,
  hubHint?: HubSlug,
): { hub: HubSlug; page: string } | null {
  const search = (hub: HubSlug) => {
    const def = HUB_ROUTES[hub];
    for (const [page, comp] of Object.entries(def.pages)) {
      if (comp === componentName) return { hub, page };
    }
    return null;
  };
  if (hubHint) {
    const hit = search(hubHint);
    if (hit) return hit;
  }
  for (const hub of HUB_SLUGS) {
    if (hub === hubHint) continue;
    const hit = search(hub);
    if (hit) return hit;
  }
  return null;
}
