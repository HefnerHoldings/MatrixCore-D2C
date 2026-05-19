// Strategisk backend-modul-katalog basert på docs/utvidelsesmuligheter-backend.md.
// Hver oppføring representerer én av de 15 strategiske kategoriene (A–O) som
// utgjør MatrixCORE som plattform-backend. Brukes av Moduler-siden til å vise
// status, aktiverings-lenke, dokumentasjons-modal og dev-detaljer (env-vars,
// avhengigheter, oppsett-steg) per modul.

export type BackendStatus = "Levert" | "Delvis" | "Ikke startet";

export interface BackendModul {
  /** A, B, C ... O — matcher kategori-koden i hoved-doc'en. */
  bokstav: string;
  /** Stabil id for deep-links og test-id (lowercase). */
  id: string;
  navn: string;
  kortBeskrivelse: string;
  status: BackendStatus;
  statusDetalj: string;
  /** Konkrete features som er MERGED (med task-nummer der det er kjent). */
  leverteFeatures: string[];
  /** Det som gjenstår før modulen er "ferdig" iht. planen. */
  gjenstaar: string[];
  /** npm-pakker / eksterne tjenester som må være på plass. */
  avhengigheter: string[];
  /** Env-vars / secrets som må settes for at modulen skal fungere fullt. */
  envVars: string[];
  /** Steg-for-steg oppsett for å ta modulen i bruk. */
  oppsettSteg: string[];
  /** Relativ sti til detaljert plan-dokument under docs/utvidelser/, hvis den finnes. */
  dokuPath?: string;
  /** Relevante arkitektur-dokumenter under docs/architecture/. */
  arkitekturDocs?: string[];
  /** Andre kategori-bokstaver denne modulen avhenger av. */
  avhengerAv?: string[];
}

export const BACKEND_MODULER: BackendModul[] = [
  {
    bokstav: "A",
    id: "baas",
    navn: "Backend-as-a-Service (BaaS)",
    kortBeskrivelse: "Public API-lag så enhver frontend (web/mobil/POS/kiosk) kan bygges på MatrixCORE.",
    status: "Levert",
    statusDetalj: "MVP-1 (#2438) + full produksjons-bredde (#2750): REST, GraphQL, WebSocket+SSE, OAuth 2.0 og utgående webhook-abonnement med HMAC, retry og dead-letter.",
    leverteFeatures: [
      "Public REST-lag under server/api-public/",
      "Per-tenant API-nøkler med scopes",
      "Rate-limit per nøkkel",
      "Idempotency-keys på muterende endepunkter",
      "Audit-logg på alle public-kall",
      "GraphQL-endepunkt under /api/v1/graphql med persisted queries og cost-cap (#2750)",
      "Sanntids-feed via WebSocket + SSE under /api/v1/realtime, bro via Postgres LISTEN/NOTIFY (#2750)",
      "OAuth 2.0 authorization-code + PKCE, refresh-token-rotation og revoke (#2750)",
      "Utgående webhooks med tenant-CRUD, HMAC-SHA256-signering, retry/backoff og dead-letter-kø (#2750)",
      "Webhook test-endepunkt + PATCH-route for tenant-self-service (#2750)",
    ],
    gjenstaar: [],
    avhengigheter: ["Express rate-limit", "Drizzle ORM", "Postgres LISTEN/NOTIFY for SSE-fanout"],
    envVars: ["POSTGRES_URL", "CACHE_TRANSPORT=postgres-notify (prod)"],
    oppsettSteg: [
      "Aktiver public-API i Funksjons-bryteren for tenanten",
      "Opprett API-nøkkel under Utvikler-konsoll → API-nøkler",
      "Velg scopes (les/skriv per ressurs)",
      "Sett rate-limit-grense (default 60/min)",
      "Test mot /api/public/v1/health med Authorization: Bearer <nøkkel>",
    ],
    dokuPath: "docs/utvidelser/A-baas.md",
    arkitekturDocs: ["docs/architecture/18-front-backend-integration.md"],
  },
  {
    bokstav: "B",
    id: "multi-channel",
    navn: "Multi-channel salg",
    kortBeskrivelse: "Selg samme katalog på marketplaces, social commerce, live shopping, POS og kiosk.",
    status: "Delvis",
    statusDetalj: "MVP-1 (#2443): feed-generator, kanal-mapping, sync-status. Bambuser live (#2379), POS-PWA (#2456), TikTok ads (#2378).",
    leverteFeatures: [
      "Bambuser-adapter med purchase.completed-webhook (#2379)",
      "Source-import-kolonner på customers/orders/products",
      "Multi-channel sync-status og avvis-varsel (#2455)",
      "POS-PWA med offline barcode-cache (#2456)",
      "TikTok Marketing API-publisher for annonser (#2378)",
      "E2E-tester for multi-channel-salg (#2457)",
    ],
    gjenstaar: [
      "TikTok Shop / Pinterest / Meta Shop full social commerce",
      "Etsy / Komplett-konnektorer",
      "Kiosk-modus utvidet",
      "CommentSold-konkurrent til Bambuser",
    ],
    avhengigheter: ["Bambuser API", "TikTok Marketing API", "Service-worker for POS offline-cache"],
    envVars: ["TIKTOK_* (fallback)", "Per-kanal config i channels.settings + connector_secrets"],
    oppsettSteg: [
      "Aktiver salgskanaler under Nettbutikk → Salgskanaler",
      "Konfigurer kanal-mapping (norske felt → engelske Amazon/Google-felt)",
      "Sett opp produkt-feed (Google Shopping XML / Meta CSV)",
      "Koble Bambuser via Koblinger → Kanal-koblinger",
      "Verifiser sync-status og avvis-varsel",
    ],
    dokuPath: "docs/utvidelser/B-multi-channel-salg.md",
    arkitekturDocs: ["docs/architecture/bambuser-integration.md", "docs/architecture/ad-platforms-tiktok.md"],
    avhengerAv: ["A", "C"],
  },
  {
    bokstav: "C",
    id: "pim-dam",
    navn: "PIM + DAM",
    kortBeskrivelse: "Sentralt produkt-master + bilde-bibliotek som sannhetskilde for multi-channel.",
    status: "Levert",
    statusDetalj: "MVP-1 (#2439) + #2496/#2751: bulk-variant-editor, AI-oversetting per locale med post-edit-bevaring, DAM rights med 30d-varsel og auto-skjult ved utløp.",
    leverteFeatures: [
      "Master-produkt-versjonering",
      "Kanal-mapping (norsk → Amazon/Google felt-skjema)",
      "AI-smart-tagging på DAM",
      "Feed-generator (Google Shopping XML, Meta CSV)",
      "Approval-workflow (kladd → review → publisert)",
      "Variantmatrise med bulk-redigering av SKU/EAN/pris/lager + unik-validering",
      "AI-oversetting (gpt-4o-mini) per locale med post-edit-bevaring",
      "DAM rights-håndtering: lisens-type, innehaver, utløp, 30d-varsel, auto-blokk ved utløp",
    ],
    gjenstaar: [],
    avhengigheter: ["OpenAI/Anthropic for tagging og oversetting", "Sharp for bilde-prosessering"],
    envVars: ["OPENAI_API_KEY", "ANTHROPIC_API_KEY"],
    oppsettSteg: [
      "Aktiver PIM-modus i Funksjons-bryteren",
      "Importer eksisterende katalog via Koblinger → WooCommerce / CSV",
      "Sett opp kanal-mapping per salgskanal",
      "Konfigurer approval-workflow (hvem kan publisere)",
      "Aktiver AI-tagging på DAM-bibliotek",
    ],
    dokuPath: "docs/utvidelser/C-pim-dam.md",
  },
  {
    bokstav: "D",
    id: "b2b",
    navn: "B2B-funksjonalitet",
    kortBeskrivelse: "Bedriftskontoer, kundespesifikke priser, kreditt-sjekk, RFQ → tilbud.",
    status: "Delvis",
    statusDetalj: "Pris-resolver (#2375), kreditt-sjekk (#2377), MVP-1 RFQ→tilbud (#2441), B2B-login storefront (#2453).",
    leverteFeatures: [
      "unified_price_lists (B2C/B2B/abo/wholesale i én tabell)",
      "Bisnode-adapter for kreditt-sjekk (#2377)",
      "RFQ → tilbud-flyt",
      "Multi-currency i pris-lister",
      "B2B-login på storefront (#2453)",
      "Checkout-gates for kreditt-krav",
    ],
    gjenstaar: [
      "Bedriftskontoer-UI med flere innkjøpere + godkjennings-hierarki",
      "Kontrakts-pris-volum-trapper med tracking",
      "RFQ → tilbud PDF-utsending med branding",
      "Forfalls-pipeline (purring + inkasso-eksport)",
    ],
    avhengigheter: ["Bisnode API", "Experian/Lindorff (skjelett)", "Stripe/Vipps for kreditt-betaling"],
    envVars: ["UNIFIED_PRICING_ENABLED=true", "BISNODE_API_KEY"],
    oppsettSteg: [
      "Skru på UNIFIED_PRICING_ENABLED feature-flag",
      "Opprett kredit-konfig per kunde under Kunde-verksted",
      "Konfigurer Bisnode-nøkkel under Koblinger → Tjenester",
      "Aktiver B2B-modus per front",
      "Test RFQ → tilbud-flyt fra storefront",
    ],
    dokuPath: "docs/utvidelser/D-b2b.md",
    arkitekturDocs: ["docs/architecture/b2b-credit.md", "docs/architecture/19-profit-engine.md"],
  },
  {
    bokstav: "E",
    id: "booking-events",
    navn: "Booking, events, tjenester",
    kortBeskrivelse: "Klinikker, frisører, restauranter, kurs, gym — booking-flyt, kalender, no-show.",
    status: "Levert",
    statusDetalj: "Levert (#2753): kalender-ressurser, tilgjengelighetsmotor, storefront-booking med Stripe-deposit, e-post/SMS-reminders, no-show-debit og event-billetter med QR-scan.",
    leverteFeatures: [
      "Kalender-ressurser (rom/staff/utstyr) med ukentlige åpningstider og blackouts",
      "Tilgjengelighetsmotor med ressurs-krav, buffer-tider og kapasitet",
      "Storefront-booking-flyt (tjeneste → tid → ressurs → betal) med Stripe-forhåndsbetaling/deposit",
      "Reminder-jobber (24t e-post + 2t SMS) via Resend/Twilio med per-tenant on/off",
      "No-show-håndtering med deposit-policy, auto-debit og blacklist-terskel",
      "Event-billetter (standard/VIP), sesongspass og QR-scan-app for inngangskontroll",
      "Auto-refusjons-revisjon ved feilet booking/billett-utstedelse (#2616)",
    ],
    gjenstaar: [
      "Google/Outlook-kalender-sync for ansatte",
      "Restaurant-spesifikk meny-UI og bord-plan",
    ],
    avhengigheter: ["Twilio for SMS-reminders", "Resend for e-post-reminders", "Stripe for deposit + no-show-debit"],
    envVars: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER", "RESEND_API_KEY", "STRIPE_SECRET_KEY"],
    oppsettSteg: [
      "Opprett ressurser under Nettbutikk → Booking-tjenester → Ressurser",
      "Definer tjenester med varighet, buffer, pris og deposit",
      "Sett no-show-policy under Nettbutikk → Booking no-show",
      "Aktiver storefront-booking-siden i front-konfig",
      "Test reminder-flow ved å opprette en booking 24t/2t fram i tid",
    ],
    dokuPath: "docs/utvidelser/E-booking-events.md",
    avhengerAv: ["A"],
  },
  {
    bokstav: "F",
    id: "membership",
    navn: "Membership + paid community",
    kortBeskrivelse: "Medlemskaps-tier, gated content, donor-management, abonnements-medlemskap.",
    status: "Delvis",
    statusDetalj: "MVP-1 (#2442): tiers, gating på artikler/video, Stripe-betalingsflyt. Vipps-recurring i pipeline (#2449).",
    leverteFeatures: [
      "Medlemskaps-tier (gratis/basic/premium/VIP)",
      "Innholds-gating på artikler/video",
      "Stripe-betalingsflyt for medlemskap",
    ],
    gjenstaar: [
      "Forum / community (Discourse/Discord-integrasjon)",
      "Donor-management for non-profit",
      "Gifting / transfer av medlemskap",
      "Vipps-recurring fullført (#2449)",
    ],
    avhengigheter: ["Stripe Subscriptions", "Vipps recurring API"],
    envVars: ["STRIPE_SECRET_KEY", "VIPPS_CLIENT_ID", "VIPPS_CLIENT_SECRET"],
    oppsettSteg: [
      "Definer medlemskaps-tiers under Nettbutikk → Medlemskap",
      "Konfigurer pris og periode per tier i Stripe",
      "Sett gating-regler på artikler/video i Innhold-studio",
      "Test betalings-flyt + tier-oppgradering",
    ],
    dokuPath: "docs/utvidelser/F-membership.md",
  },
  {
    bokstav: "G",
    id: "sok-anbefalinger",
    navn: "Søk + anbefalinger",
    kortBeskrivelse: "Typesense-basert søk med stavekontroll, fuzzy match, click-tracking og recommendation engine.",
    status: "Delvis",
    statusDetalj: "MVP-1 (#2444): Typesense, did-you-mean, click-tracking, sync fra produkt-master. #2459: Typesense på kategori-filtrerte søk.",
    leverteFeatures: [
      "Typesense-oppsett med per-tenant kolleksjoner",
      "Did-you-mean (stavekorreksjon + fuzzy match)",
      "Click-tracking per query",
      "Produkt-master → Typesense sync",
      "Kategori-filter via Typesense (#2459)",
    ],
    gjenstaar: [
      "Synonym-ordbøker per språk + bransje (UI-editor)",
      "Recommendation engine ('kjøpt sammen', 'personlig for deg')",
      "A/B-rammeverk for relevans-tuning",
      "Merchandising-regler (boost/bury)",
    ],
    avhengigheter: ["Typesense-server", "typesense npm-pakke"],
    envVars: ["TYPESENSE_HOST", "TYPESENSE_API_KEY"],
    oppsettSteg: [
      "Sett opp Typesense-instans (selvhostet eller cloud)",
      "Sett TYPESENSE_HOST + TYPESENSE_API_KEY i Secrets",
      "Trigg initial index-rebuild fra Nettbutikk → Søke-indeks-status",
      "Verifiser query-respons via storefront-søk",
    ],
    dokuPath: "docs/utvidelser/G-sok-anbefalinger.md",
    arkitekturDocs: ["docs/architecture/15-storefront-search.md"],
    avhengerAv: ["C"],
  },
  {
    bokstav: "H",
    id: "cdp",
    navn: "Customer Data Platform (CDP)",
    kortBeskrivelse: "Identity resolution, event-stream, audience-eksport til Meta/Google/Klaviyo, reverse ETL.",
    status: "Delvis",
    statusDetalj: "MVP-1 (#2440): Track/Identify/Page event-stream + audience-export utgående. Customer-Hub utvidet med identity-graph.",
    leverteFeatures: [
      "Formell event-stream (Track/Identify/Page)",
      "Audience-export utgående til Meta/Google/TikTok/Klaviyo",
      "Identity-graph på tvers av kilder",
      "Segmenter / RFM",
      "Duplikat-merge med to-stegs bekreftelse (#2386, #2421)",
      "IDOR-vern på CDP-endepunkter (#2433)",
    ],
    gjenstaar: [
      "Unified Profile API for tredjeparts-apper",
      "Drag-drop segment-builder",
      "Predictive scoring utover RFM (churn-ML)",
      "Full event-explorer-UI",
    ],
    avhengigheter: ["Meta CAPI", "Google Ads API", "Klaviyo API", "Anthropic for predictive scoring"],
    envVars: ["Per-destinasjon config i cdp_destinations.settings + connector_secrets"],
    oppsettSteg: [
      "Aktiver CDP-event-stream under Marked → CDP-eventstream",
      "Konfigurer audience-destinasjoner under Marked → CDP-destinasjoner",
      "Sett opp identity-graph-regler under Marked → CDP-identitet",
      "Test reverse-ETL ved å eksportere et segment til Meta",
    ],
    dokuPath: "docs/utvidelser/H-cdp.md",
    avhengerAv: ["A"],
  },
  {
    bokstav: "I",
    id: "helpdesk",
    navn: "Helpdesk + live chat med Orb-handoff",
    kortBeskrivelse: "Tickets, SLA, Orb førstelinje med menneske-handoff, knowledge base, CSAT.",
    status: "Delvis",
    statusDetalj: "MVP-1 (#2445): tickets, SLA, Orb-handoff. KB + Orb auto-svar (#2466), CSAT-pakke (#2465, #2472, #2479, #2480, #2471, #2473).",
    leverteFeatures: [
      "Tickets fra e-post/chat i én innboks",
      "SLA-policy + tildeling",
      "Menneske-handoff fra Orb",
      "Knowledge base + Orb auto-svar (#2466)",
      "CSAT ved ticket-close (#2465)",
      "Varsel ved lav CSAT 1-2 (#2480)",
    ],
    gjenstaar: [
      "Live-chat-widget på storefront-fronter",
      "Macros + svarmaler-bibliotek",
      "Eskalerings-regler på SLA-brudd",
      "Integrasjon mot Instagram/Facebook DM",
    ],
    avhengigheter: ["Resend for e-post-inbound", "Anthropic/OpenAI for Orb"],
    envVars: ["RESEND_API_KEY", "RESEND_WEBHOOK_SECRET", "ANTHROPIC_API_KEY"],
    oppsettSteg: [
      "Sett opp Resend inbound-webhook → /api/admin/helpdesk/inbound",
      "Konfigurer SLA-policy under Nettbutikk → Helpdesk-SLA",
      "Last opp KB-artikler under Nettbutikk → Helpdesk-KB",
      "Aktiver Orb-handoff i innboks-innstillinger",
      "Test CSAT-flyt ved å lukke en ticket",
    ],
    dokuPath: "docs/utvidelser/I-helpdesk.md",
    avhengerAv: ["A", "H"],
  },
  {
    bokstav: "J",
    id: "compliance",
    navn: "Compliance + tilgjengelighet",
    kortBeskrivelse: "GDPR DSR, cookie-banner, WCAG 2.2-skann, data-residency, DPA-håndtering.",
    status: "Delvis",
    statusDetalj: "consent_log finnes, audit-logger utvidet (#2433). GDPR DSR-flow gjenstår — siste Tier-1-blokker før SaaS-launch.",
    leverteFeatures: [
      "consent_log på tvers av fronter",
      "Audit-logger med human-pass-rollback, IDOR-avslag",
    ],
    gjenstaar: [
      "GDPR DSR-flow (eksport/sletting per kunde-forespørsel)",
      "Full cookie-banner-orchestrator",
      "WCAG-skann av storefronts",
      "Data-residency-valg per tenant (EU/US)",
      "DPA-håndtering per integrasjon",
    ],
    avhengigheter: ["Puppeteer for WCAG-skann", "Object storage for DSR-eksport"],
    envVars: ["PRIVATE_OBJECT_DIR"],
    oppsettSteg: [
      "Aktiver consent_log under Innstillinger → GDPR",
      "Sett opp cookie-banner-mal under Innhold → Cookie-banner",
      "GDPR DSR-pipeline må implementeres (ikke ferdig)",
    ],
  },
  {
    bokstav: "K",
    id: "mobile",
    navn: "Mobile + native-app-backend",
    kortBeskrivelse: "Device-registry, deep-linking, remote app-config, in-app purchase, app store metadata.",
    status: "Delvis",
    statusDetalj: "Push-infrastruktur (VAPID + FCM + APNS via #2524) på plass. Device-registry og app-config gjenstår.",
    leverteFeatures: [
      "VAPID web-push (push_subscriptions)",
      "FCM service-account-OAuth (#2524)",
      "APNS ES256-JWT signering (#2524)",
      "Per-tenant push-credentials via connector_secrets (#2524)",
    ],
    gjenstaar: [
      "Device-registry (push-tokens per enhet, OS-versjon, app-versjon)",
      "Deep-linking + universal links",
      "Remote app-config (feature-flags styrt fra admin)",
      "In-app purchase + receipt validation (Apple, Google)",
      "App store metadata sync",
    ],
    avhengigheter: ["google-auth-library (FCM)", "node:crypto (APNS ES256)", "web-push (VAPID)"],
    envVars: [
      "VAPID_PUBLIC_KEY",
      "VAPID_PRIVATE_KEY",
      "VAPID_SUBJECT",
      "FCM_SERVICE_ACCOUNT_JSON",
      "APNS_AUTH_KEY",
      "APNS_KEY_ID",
      "APNS_TEAM_ID",
      "APNS_DEFAULT_BUNDLE_ID",
    ],
    oppsettSteg: [
      "Sett VAPID-nøkler i Secrets (kjør npx web-push generate-vapid-keys)",
      "Last opp FCM service-account-JSON til FCM_SERVICE_ACCOUNT_JSON",
      "Last opp APNS .p8-fil til APNS_AUTH_KEY (med \\n-normalisering)",
      "Sett APNS_KEY_ID + APNS_TEAM_ID + bundle-id",
      "Test push via Nettbutikk → Mobil-app",
    ],
  },
  {
    bokstav: "L",
    id: "tax-currency",
    navn: "Tax + multi-currency",
    kortBeskrivelse: "Tax-engine for utland, multi-MVA, multi-currency med lokal prisrunding, tolldeklarasjon.",
    status: "Levert",
    statusDetalj: "Tripletex (#2376), multi-currency pris-lister (#2441), tax-engine for utland med Avalara/TaxJar/built-in EU/UK/US (#2493), kvartalsvis EU OSS-rapport, CN22/CN23 tolldeklarasjon med ekte HS-koder + ECB-kurs, storefront valuta-konvertering med per-valuta rundings-regel (#2757).",
    leverteFeatures: [
      "Norsk MVA via Tripletex-konnektor med token-cache, retries, idempotens (#2376)",
      "Multi-currency i unified_price_lists (#2441)",
      "Tax-engine-adapter Avalara + TaxJar med fallback til built-in EU/UK/US/NO (#2493)",
      "HMRC + VIES VAT-validering for B2B reverse-charge (#2493)",
      "Tax_rates per (land, kategori, provider) med versjonering (#2493)",
      "EU OSS kvartalsvis scheduler-jobb med CSV/XML-eksport (#2493)",
      "CN22/CN23 tolldeklarasjon med ekte HS-koder, produkt-vekter og ECB-kurs NOK→EUR (#2757)",
      "Storefront /api/storefront/v1/locales eksponerer baseCurrency, supportedCurrencies, rates og roundingRules (#2757)",
      "Per-valuta rundings-regler: psychological_99, nearest_1, nearest_10, none (#2757)",
      "ECB daglig kurs-sync (~hver 4. time) + Norges Bank fallback med in-memory cache",
    ],
    gjenstaar: [
      "US sales tax-engine for delstater uten Avalara-dekning (out of scope)",
    ],
    avhengigheter: ["Tripletex API", "Avalara REST API (valgfritt)", "TaxJar REST API (valgfritt)", "ECB eurofxref-daily", "PostNord/Bring for CN22/CN23-vedlegg"],
    envVars: ["TRIPLETEX_CONSUMER_TOKEN", "TRIPLETEX_EMPLOYEE_TOKEN", "Per-tenant: tenant_tax_configs (provider + registreringsnr)"],
    oppsettSteg: [
      "Konfigurer Tripletex under Koblinger → Regnskaps-konnektor",
      "Sett opp tenant_tax_configs per land (provider + reg.nr) via /api/admin/tax/config",
      "Refresh tax_rates: POST /api/admin/tax/rates/refresh",
      "Velg rateMode på front_locales (manual eller ecb_daily) + roundingRules per valuta",
      "OSS-rapport: automatisk daglig sjekk, eller manuell POST /api/admin/tax/oss-reports",
      "Tolldeklarasjon: auto-generert i checkout-pipeline når land != NO",
    ],
    arkitekturDocs: ["docs/architecture/06-accounting.md"],
  },
  {
    bokstav: "M",
    id: "marketplace",
    navn: "Marketplace / multi-vendor",
    kortBeskrivelse: "Vendor-onboarding, splittet payout via Stripe Connect, kommisjons-motor, vendor-portal.",
    status: "Ikke startet",
    statusDetalj: "Hele kategorien gjenstår.",
    leverteFeatures: [],
    gjenstaar: [
      "Vendor-onboarding (KYC, bank-sjekk)",
      "Splittet payout (Stripe Connect, Adyen MarketPay)",
      "Kommisjons-motor (% per kategori, per vendor)",
      "Vendor-portal (egne ordrer, lager, payouts)",
      "Felles handlekurv (flere vendors i én checkout)",
    ],
    avhengigheter: ["Stripe Connect", "KYC-leverandør"],
    envVars: ["STRIPE_CONNECT_CLIENT_ID"],
    oppsettSteg: [
      "Modul ikke implementert ennå",
      "Følg utvidelsesmuligheter-backend.md kategori M for plan",
    ],
  },
  {
    bokstav: "N",
    id: "app-marketplace",
    navn: "App marketplace + extensions",
    kortBeskrivelse: "Tredjeparts-apper kjørt i sandbox, app-katalog, inntekts-deling, theme-marketplace.",
    status: "Ikke startet",
    statusDetalj: "Eksplisitt parkert (mai 2026) — sikkerhetsmodell for tredjeparts-kode er for stor en innsats før kjerne-produktet er bredt nok.",
    leverteFeatures: [],
    gjenstaar: [
      "Extension-API (sandbox-kjørte tredjeparts-funksjoner)",
      "App-katalog med betaling",
      "Inntekts-deling (vi tar % av app-salg)",
      "Webhook + UI-extension-points",
      "Theme-marketplace for storefront-templates",
    ],
    avhengigheter: ["Isolert JS-runtime (V8 isolates / Deno)"],
    envVars: [],
    oppsettSteg: ["Modul parkert — ikke planlagt før kjerne-produktet er bredere"],
  },
  {
    bokstav: "O",
    id: "observability",
    navn: "Observability for tenanter",
    kortBeskrivelse: "Status-side, performance-budsjett, error-tracking, cost-attribution per tenant.",
    status: "Delvis",
    statusDetalj: "Tenant-roller + audit + cross-org-access-log + automation-runs. Cost-attribution finnes implisitt for AI-jobber.",
    leverteFeatures: [
      "Audit-logg per tenant",
      "Cross-org-access-log",
      "automation_runs-logg for AI-jobber",
      "Performance-budsjett-side (matrixcore/perf-budsjett)",
      "Tenant-feil-aggregering (matrixcore/tenant-feil)",
    ],
    gjenstaar: [
      "Status-side per tenant (uptime, hendelser)",
      "Sentry-stil error-tracking",
      "Cost-attribution-dashboard per AI-funksjon per tenant",
      "Audit-eksport til kundens DWH (Parquet)",
    ],
    avhengigheter: ["Sentry SDK (når lagt til)", "Parquet-eksport (når lagt til)"],
    envVars: [],
    oppsettSteg: [
      "Se Drift → Performance-budsjett for latency-mål",
      "Se Drift → Tenant-feil for aggregerte feil",
      "Cost-attribution-dashboard må bygges før SaaS-launch (kategori O kritisk)",
    ],
    arkitekturDocs: ["docs/architecture/20-audit-parquet-export.md"],
  },
];

export const BACKEND_MODUL_STATS = (() => {
  const total = BACKEND_MODULER.length;
  const levert = BACKEND_MODULER.filter((m) => m.status === "Levert").length;
  const delvis = BACKEND_MODULER.filter((m) => m.status === "Delvis").length;
  const ikkeStartet = BACKEND_MODULER.filter((m) => m.status === "Ikke startet").length;
  return { total, levert, delvis, ikkeStartet };
})();
