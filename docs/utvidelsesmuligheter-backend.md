# MatrixCORE — utvidelsesmuligheter for å bli en bredere plattform-backend

Refleksjon over hva MatrixCORE er i dag, hvor sammenligningsplattformene står, og hvilke funksjoner som vil gjøre oss til en troverdig backend for mange flere typer virksomheter — ikke bare våre egne nettbutikker.

---

## 1. Hvor vi står i dag (kort)

**Sterkt:**
- E-handel-kjernen (ordre, produkter, lager, abo, retur, fraud, økonomi)
- Marketing-stack (flows, e-post, SMS, push, kampanjer, surveys, lojalitet)
- Innhold + autopilot (artikler, landingsbygger, SEO Radar)
- AI-integrasjon (Claude + GPT-4o gjennom hele stacken)
- Multi-front + decoupled storefront-arkitektur
- Integrasjoner: WooCommerce, Stripe/Vipps/Klarna, PostNord/Bring, Resend/Twilio, Meta CAPI, GA4, Tripletex

**Hull (vurdert mot Shopify, Salesforce Commerce, BigCommerce, Sanity, Cratejoy, Recurly, Klaviyo):**
- B2B / wholesale-UI (har bare data-laget skissert)
- PIM (Product Information Management) som sannhetskilde for multi-channel
- POS / fysisk retail
- Booking, events, tickets
- Marketplace (multi-vendor med kommisjon + payouts)
- Public API for tenanter (selvbetjent integrasjon)
- App / extension marketplace
- Helpdesk + live chat (vi har Orb AI, men ikke menneske-handoff)
- Search-as-service for fronter (typesense/meili)
- Recommendation engine
- Full mobil-app-backend (push finnes, men ikke device-management, deep links, app-config)
- Multi-currency + multi-language (storefront-laget)
- Salgskanaler (Amazon, eBay, Finn, Instagram Shop, TikTok Shop)
- Social commerce + live shopping
- Print-on-demand / dropship-konnektorer
- Tax-engine (utover norsk MVA)
- WCAG / tilgjengelighets-verktøy
- GDPR DSR-flow (data-eksport og slett-på-forespørsel)

---

## 1b. Status pr. mai 2026 — hva er gjort vs hva som gjenstår

Denne tabellen oppsummerer leveranser som er MERGED siden planen ble skrevet. For detaljer pr. kategori, se status-blokken øverst i hver fil under `docs/utvidelser/`.

| Kategori | Levert (MERGED) | Gjenstår — neste steg |
|---|---|---|
| **Multi-tenant fundament** | Hierarki tenants→orgs→brands→fronter (`shared/schema/multi-tenant.ts`), bootstrap, scope-middleware med roller, sharing-policy, cross-org-grants/log, OrgBrandPicker i NerveShell. Task #2294. | Full RLS / repo-refactor av eksisterende queries. Middleware er attach-context-shim, ikke enforcer. |
| **A. BaaS** | — Ingenting av public REST/GraphQL/OAuth/webhook-system levert ennå. Intern `/api/storefront/v1` finnes (decoupled storefront), men ikke per-tenant API-nøkler. | Hele kategorien gjenstår. Start på MVP-1 (REST + API-nøkler + idempotency). |
| **B. Multi-channel salg** | **B4 Live shopping**: Bambuser-adapter (`server/services/channels/bambuser-adapter.ts`), webhook `purchase.completed` → ekte ordre m/ `source_kind='bambuser'`, lager-trekk, admin-sync (#2379). Source-import-kolonner (`source_platform`, `source_id`, `source_front_id`) på `customers`/`orders`/`products` med per-front unique-indeks — fundament for å kunne ta imot ordre/kunder/produkter fra eksterne kanaler. **Annonse-publisering** (ikke salg, men beslektet): TikTok Marketing API-publisher (#2378) ved siden av Meta/Google. | B1 marketplace-konnektorer (Amazon/eBay/Finn/Etsy), B2 social commerce (TikTok Shop/Pinterest/Meta Shop), B3 Google Merchant feed, B5 POS, B6 Kiosk. CommentSold mangler. |
| **C. PIM + DAM** | `products.brand_id` + `tenant_id` backfilled (multi-tenant bootstrap). Eksisterende variant-data + asset-håndtering uendret. | Hele kategori-strukturen (versjonering, channel-mapping, AI-tagging, feed-generator, approval-workflow) gjenstår. |
| **D. B2B-funksjonalitet** | **D1+D3 Pris-resolver**: `unified_price_lists` (#2375, #2410–#2412) — én sannhetskilde for B2C/B2B/abo/kampanje/wholesale, bak `UNIFIED_PRICING_ENABLED`-flagg. Legacy `price_lists`/`b2b_price_lists` slettet (#2412). **D4 Kreditt-sjekk**: Bisnode-adapter + Experian/Lindorff-skjelett, cache-TTL, override-policy (stub kun i dev), audit-logg, `evaluateCreditForOrder` strammer admin-grensen (#2377). **Profit Engine fase 1–3**: kost-stack, faktisk margin-snapshot pr. ordre (`orders_actual_economics`), LTV/kampanje-tak/B2B-tilbuds-bygger — leverer økonomisk fundament for B2B-tilbud/kontrakter. | D2 Bedriftskontoer-UI (datamodell finnes), kjøps-godkjenning, D5 RFQ→tilbuds-flyt med PDF-utsending, D6 kontrakts-pris-volum-tracking, multi-currency i pris-listene, forfalls-pipeline (purring + inkasso-eksport). |
| **E. Booking, events, tjenester** | — Ikke startet. | Hele kategorien gjenstår. |
| **F. Membership + paid community** | — Ikke startet (eksisterende abo-engine for fysiske produkter er urørt). | Hele kategorien gjenstår. |
| **G. Søk + anbefalinger** | Utvidet `search_analytics_events` med `query_id`/`took_ms`/`had_typo_correction`/`device_class`/`from_query`/`session_id`/`visitor_id` + indekser — fundament for "no-results"-rapport og A/B-tuning. Ingen Typesense/Meili enda. | Hele G1–G6 gjenstår (Typesense-oppsett, synonym-editor, did-you-mean, recommendations, A/B-rammeverk, merchandising-regler). |
| **H. CDP** | Customer-Hub er kraftig utvidet: identity-graph (eksisterende), segmenter/RFM (eksisterende), sammenslåing av duplikat-kunder med to-stegs bekreftelse + Vitest-lås (#2386, #2421), notater + tidslinje-kommentarer med tråder/edit-locks/@mentions/conflict-banner (#2419, #2420, #2429), kunde-aktivitetslog, IDOR-vern på kommentar-redigering. | Formell event-stream (Track/Identify/Page), Unified Profile API, drag-drop segment-builder (utover dagens), reverse-ETL til Meta/Google/TikTok/Klaviyo, predictive scoring (utover RFM), event-explorer. |
| **I. Helpdesk + live chat** | — Orb AI finnes (admin-assistent), men ingen menneske-handoff. | Hele kategorien gjenstår. |
| **J. Compliance + tilgjengelighet** | Eksisterende `consent_log`, audit-logger på tvers (utvidet med human-pass-rollback, B2B-credit-checks, cross-org-access). | GDPR DSR-flow (eksport/sletting), full cookie-banner-orchestrator, WCAG-skann av storefronts, data-residency-valg, DPA-håndtering. |
| **K. Mobile + native-app-backend** | — Push-infrastruktur (VAPID) finnes, ikke device-registry. | Hele kategorien gjenstår. |
| **L. Tax + multi-currency** | — Norsk MVA finnes via Tripletex-konnektor (#2376 — ekte API m/ token-cache, retries, idempotens). | Tax-engine for utland, multi-currency pricing, EU OSS, tolldeklarasjon. |
| **M. Marketplace / multi-vendor** | — Ikke startet. | Hele kategorien gjenstår. |
| **N. App marketplace + extensions** | — Ikke startet. | Hele kategorien gjenstår. |
| **O. Observability for tenanter** | Tenant-roller + audit-logg + cross-org-access-log + automation-runs-logg på plass. Kost-attribution finnes implisitt via `automation_runs` for AI-jobber. | Status-side per tenant, performance-budsjetter (LCP/CLS), Sentry-stil error-tracking, Cost-attribution-dashboard, audit-eksport til kundens DWH. |

### Sideleveranser som ikke ligger direkte i utvidelses-planen, men styrker fundamentet

- **Article Hub + Autopilot innholdsmotor** (#2382): kvalitets-rapporter, edit-locks (artikkel-nivå), auto-improvement (critic→refresh→human-pass→re-critic), schedule-retries med backoff, cluster-suggestions, widget-anbefalinger. Bidrar til G (søk/anbefalinger) og H (CDP) når innhold-events kobles på.
- **Human-pass på AI-tekst** (#2414, #2430, #2431): diff-visning, audit-rollback pr. generering (8 kall-steder), inline-banner i editor, regresjonstest. Forbereder F (membership content gating) og C (PIM-innhold).
- **Konfigurerbare terskler** (#2380): fraud-score-terskel, default frakt-vekt, Klaviyo API-versjon, Autopilot LLM-kost-kontroll. Bygger på vei mot O (observability) og K (mobile config).
- **Destruktiv-drift-guard** (#2381): hindrer at ensure-only-tabeller/-kolonner droppes stille av `db:push --force`. Operasjonell sikkerhet.

---

## 2. Strategiske utvidelses-kategorier

### A. Backend-as-a-Service (gjør MatrixCORE til API-først plattform)
Mål: enhver frontend (web, mobil-app, kiosk, POS, smart-TV) kan bygges på MatrixCORE som rent API-lag.

- **Public REST + GraphQL API** med per-tenant API-nøkler, scopes, rate-limit, audit
- **WebSocket / SSE-feed** for sanntid (ordre, lager, push)
- **OAuth 2.0** for tredjeparts-apper som vil snakke med en tenants data
- **Webhook-system for tenanter** (ikke bare oss-til-andre, men tenanten kan abonnere på egne events)
- **Idempotency-keys** på alle muterende endpoints

### B. Multi-channel salg (ut over egne fronter)
Selg samme katalog på mange flater.

- **Marketplace-konnektorer:** Amazon, eBay, Finn, Etsy, Komplett
- **Social commerce:** Instagram Shop, TikTok Shop, Facebook Shop, Pinterest
- **Google Shopping + Merchant Center**
- **Live shopping** (egen widget + integrasjon mot Bambuser/CommentSold)
- **POS / fysisk retail** (kasseapp + barcode + kvittering)
- **Kiosk-modus** (selvbetjente terminaler i butikk)

### C. PIM + DAM som sannhetskilde
For at multi-channel skal fungere må produkt-data være ren ett sted.

- **Sentralt produkt-master** (PIM): én produkt-rekord, mange kanal-projeksjoner
- **Variantmatrise** (størrelse × farge × materiale med per-variant SKU/EAN)
- **DAM (Digital Asset Manager)** med smart-tagging via AI
- **Channel-mapping** (norske felter → engelske Amazon-felter, AI-oversettelse)
- **Product feeds** (Google Shopping XML, Meta CSV, Klaviyo, etc.)
- **Approval-workflow** (kladd → review → publisert)

### D. B2B-funksjonalitet
Gir tilgang til hele B2B-vertikalen.

- **Kundespesifikke priser + rabatter**
- **Bedriftskontoer** (én konto, flere innkjøpere, kjøps-godkjenning)
- **Pris-listener** (NOK, EUR, USD, kunde-segmenter)
- **Kreditt-vilkår + faktura-betingelser** (NET 30/60/90)
- **Tilbudsmotor** (RFQ → tilbud → ordre)
- **Kontrakts-priser** (volumrabatt-trapper)

### E. Booking, events, tjeneste-salg
Åpner for klinikker, frisører, restauranter, kursarrangører, gymtimer.

- **Kalender-ressurser** (rom, ansatt, utstyr)
- **Tilgjengelighetsmotor** (åpningstider, blackout, kapasitet)
- **Booking-flyt** (velg tjeneste → tid → ressurs → betal)
- **Reminder-flow** (e-post/SMS før time)
- **No-show-håndtering** (deposits, automatisk omdebitering)
- **Event-billetter** (engangs-event, sesongspass, abonnements-medlemskap)

### F. Membership + paid community
For sider hvor produktet er tilgang, ikke fysisk vare.

- **Medlemskaps-tier** (gratis, basic, premium, VIP)
- **Innholds-gating** (artikler/video bak medlemskap)
- **Forum / community** (eller integrasjon mot Discourse/Discord)
- **Donor-management** (for veldedige org / non-profit)

### G. Søk + anbefalinger
Forventet baseline i moderne netthandel.

- **Søk-as-a-service** (Typesense eller Meilisearch under panseret)
- **Synonym-ordbøker per språk + bransje**
- **Stavekontroll, fuzzy match, "mente du..."**
- **Recommendation engine** ("kjøpt sammen", "ofte sett etter", "personlig for deg")
- **A/B-testbar relevans-tuning**

### H. Customer Data Platform (CDP) — formaliser det vi har
Vi har segmenter, men ikke et fullverdig CDP.

- **Identity resolution** på tvers av kilder (e-post, telefon, device-id, cookie)
- **Event-stream-bibliotek** (alle interaksjoner samlet)
- **Predictive scoring** (churn, LTV, neste kjøp — vi har RFM, kan utvides)
- **Audience-eksport** til Meta, Google, Klaviyo (vi har CAPI inn — utvid utgående)
- **Reverse ETL** (push segmenter til alle kanaler i ett klikk)

### I. Helpdesk + live chat (med Orb-handoff)
Vi har Orb AI — men ikke menneske-handoff.

- **Tickets** (e-post/chat/sosiale medier i én innboks)
- **Live-chat-widget** med Orb som førstelinje, menneske som andrelinje
- **Macros + svarmaler**
- **SLA-policy + eskalering**
- **Knowledge base** (selvbetjenings-FAQ knyttet til Orb)

### J. Compliance + tilgjengelighet
Krav i mange markeder, mangler vi.

- **GDPR DSR-flow** (kunde ber om eksport/sletting → automatisert pipeline)
- **Consent management** (vi har consent_log — bygg full Cookie-banner-orchestrator)
- **WCAG 2.2-skann** av storefront-bundler
- **PCI-skann** av forms (vi bruker hostede PSP-felt, men mock-test)
- **Data-residency** (la SaaS-kunde velge EU vs. US lagring)
- **DPA-håndtering** (data processing agreements per integrasjon)

### K. Mobile + native-app-backend
- **Device-registry** (push-tokens per enhet, OS-versjon, app-versjon)
- **Deep-linking + universal links**
- **Remote app-config** (feature-flags styrt fra admin, uten app-update)
- **In-app purchase + receipt validation** (Apple, Google)
- **App store metadata sync**

### L. Tax + multi-currency på ordentlig
- **Tax-engine** (Avalara/TaxJar-stil) for internasjonale salg
- **Multi-currency pricing** (auto-konvertering, lokale prisrunder)
- **Multi-MVA** per land (EU OSS, UK VAT)
- **Tolldeklarasjon** (CN22/CN23 ut av Norge)

### M. Marketplace / multi-vendor
Lar tenanter selge på vegne av andre.

- **Vendor-onboarding** (KYC, bank-sjekk)
- **Splittet payout** (Stripe Connect, Adyen MarketPay)
- **Kommisjons-motor** (% per kategori, per vendor)
- **Vendor-portal** (egne ordrer, lager, payouts)
- **Felles handlekurv** (kunde kjøper fra flere vendors i én checkout)

### N. App marketplace + extensions
Gjør plattformen utvidbar uten at vi koder alt.

- **Extension-API** (sandbox-kjørte tredjeparts-funksjoner)
- **App-katalog** (tenanter installerer apper, betaler for dem)
- **Inntekts-deling** (vi tar % av app-salg)
- **Webhook + UI-extension-points** (apper kan rendre i admin)
- **Theme-marketplace** for storefront-templates

### O. Observability for tenanter
Drift-eksellens som salgs-argument.

- **Status-side per tenant** (uptime, hendelser)
- **Performance-budsjetter** (LCP/CLS-mål per front)
- **Error-tracking** (Sentry-stil, integrert)
- **Cost-attribution** (hvilken AI-funksjon koster hvor mye, per tenant)
- **Audit-eksport** (CSV/Parquet til kundens egen data-warehouse)

---

## 3. Prioritert utvidelses-tier

### Tier 1 — høy effekt, lav kompleksitet (gjør nå, mens multi-tenant bygges)
1. **Public REST API + API-nøkler + rate-limit** (åpner BaaS-spillet)
2. **PIM-konsolidering** (vi har data, mangler bare UX og channel-mapping)
3. **Søk-as-a-service** (Typesense — én-dag-integrasjon med stor effekt på storefronts)
4. **GDPR DSR-flow** (sletting/eksport — juridisk krav, ikke valgfritt)
5. **Multi-currency** (storefront-laget tar imot, admin viser i base-valuta)

### Tier 2 — høy effekt, medium kompleksitet (neste 6 måneder)
6. **B2B-modul** (kundespesifikke priser, bedriftskontoer, RFQ)
7. **Helpdesk + live chat med Orb-handoff** (utvider Orb fra widget til full kanal)
8. **Recommendation engine** (booster konvertering på alle storefronts)
9. **Multi-channel salgs-konnektorer** (start med Google Shopping, så Meta, så Amazon)
10. **CDP formalisering** (identity resolution + reverse ETL)

### Tier 3 — vertikals-spesifikt (åpne nye kundetyper)
11. **Booking + events** (åpner tjeneste-virksomheter)
12. **Membership / paid community** (åpner content creators, bransjeforeninger)
13. **POS / fysisk retail** (åpner butikkjeder)
14. **Marketplace / multi-vendor** (åpner mediator-virksomheter)
15. **Mobile-app-backend** (åpner native-app-bygging)

### Tier 4 — strategiske forsterkninger
16. **App marketplace + extensions** (gjør plattformen selv-skalerende)
17. **Tax-engine for utland** (åpner internasjonal vekst)
18. **WCAG-tooling** (offentlig sektor, EU AAA-kompatibel)
19. **Data-residency-valg per tenant** (premium-prising)

---

## 4. Hva betyr dette for arkitektur-arbeidet vi planlegger

Vi bygger uansett multi-tenant-fundamentet (tenants → orgs → brands → fronter). Når det er på plass, bør hver Tier-1-funksjon designes inn slik at den **respekterer scope-modellen fra dag én**:

- **Public API** scopes alltid på tenant + (org/brand/front via kall-kontekst).
- **PIM-master** lever på org-nivå (eid av juridisk selskap), brands påvirker bare branding-felter.
- **Søk-as-a-service** har én Typesense-kolleksjon per tenant, med filter for org/brand/front.
- **GDPR DSR** har bryterne på tenant-nivå men eksekverer per kunde (på tvers av orgs i tenanten — utnytter at kunder er delt på tenant-nivå).
- **Multi-currency** ligger på `brand` (et brand prises ofte konsistent), kan overstyres per front for kampanjer.

Med andre ord: **multi-tenant-fundamentet er ikke en parallell innsats — det er forutsetningen** for at all senere utvidelse blir ren.

---

## 5. Posisjonering — hva slags plattform blir vi?

Med Tier 1 + Tier 2 plassert: **et nordisk Shopify-alternativ med dyp AI-integrasjon, marketing-stack innebygget, og B2B-readiness fra dag én**.

Med Tier 3 og 4: **en bransje-uavhengig commerce + content + community-plattform** som dekker tjeneste-virksomheter, fysisk retail, marketplaces og medlemskaps-modeller.

Konkurrenter å holde øye med:
- **Shopify** (sterk e-handel, men svak på AI/automation og B2B uten dyre tilleggspakker)
- **commercetools** (sterk på headless + composable, svak på out-of-the-box marketing)
- **Sanity / Contentful** (sterke på CMS, har ikke commerce)
- **Klaviyo + Recharge** (sterke på respektive vertikal, ikke plattform)
- **Centra / Cratejoy** (nordisk DTC + abo)

Vår vinkel: **én norsk plattform som dekker hele kunde-livssyklusen + skalerer til SaaS for andre virksomheter**, med AI som integrert lag (ikke add-on).

---

## 6. Spørsmål som må besvares før vi prioriterer

1. **Skal MatrixCORE være ren BaaS** (kun API, kunden bygger sin egen UI), eller fortsette å levere ferdig admin-UI også? (Jeg foreslår: begge — adminen er en av flere klienter mot API-laget.)
2. **Hvilke vertikaler ønsker vi å åpne aktivt mot SaaS-markedet?** (DTC e-handel, B2B, klinikker/booking, eller alle?)
3. **Skal vi bygge app-marketplace** (åpner økosystem, men krever sikkerhetsmodell for tredjeparts-kode)?
4. **Hvor langt skal Orb gå?** Bare admin-assistent, eller også end-customer-fasade på alle storefronter?
5. **Skal vi prising på AI-bruk** mot SaaS-kunder (pass-through eller marginpåslag)?

---

## Anbefaling

Lås Tier 1 inn som del av **post-multi-tenant-arbeidet**. Det er fem leveranser som hver står på 1–3 ukers innsats, til sammen ~2 måneders arbeid, og som **dramatisk** øker hvor mange typer virksomheter MatrixCORE kan være backend for.

Tier 2 og 3 styres av hvilke vertikaler vi ønsker å bevise oss innen først. Foreslår: **B2B og helpdesk** først (utvider direkte verdien for våre egne fronter), deretter **booking eller POS** basert på første SaaS-kunde sin bransje.
