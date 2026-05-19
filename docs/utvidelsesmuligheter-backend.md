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

## 1b. Status pr. 15. mai 2026 — hva er gjort vs hva som gjenstår

Denne tabellen oppsummerer leveranser som er MERGED siden planen ble skrevet. For detaljer pr. kategori, se status-blokken øverst i hver fil under `docs/utvidelser/`.

**Stor oppdatering mai 2026**: MVP-1 levert for kategoriene A, B, C, D, F, G, H og I. Kategoriene E, K, M og N er fortsatt ikke startet.

| Kategori | Levert (MERGED) | Gjenstår — neste steg |
|---|---|---|
| **Multi-tenant fundament** | Hierarki tenants→orgs→brands→fronter (`shared/schema/multi-tenant.ts`), bootstrap, scope-middleware med roller, sharing-policy, cross-org-grants/log, OrgBrandPicker i NerveShell. Task #2294. | Full RLS / repo-refactor av eksisterende queries. Middleware er attach-context-shim, ikke enforcer. |
| **A. BaaS** | **MVP-1 levert (#2438)**: public REST-laget under `server/api-public/`, per-tenant API-nøkler med scopes og rate-limit, idempotency-keys på muterende endpoints, audit-logg. Intern `/api/storefront/v1` (decoupled storefront) består uendret. | GraphQL, WebSocket/SSE-feed, OAuth 2.0 for tredjeparts-apper, webhook-abonnement for tenanter (utgående events). |
| **B. Multi-channel salg** | **B4 Live shopping**: Bambuser-adapter (`server/services/channels/bambuser-adapter.ts`), webhook `purchase.completed` → ekte ordre m/ `source_kind='bambuser'`, lager-trekk, admin-sync (#2379). Source-import-kolonner (`source_platform`, `source_id`, `source_front_id`) på `customers`/`orders`/`products` med per-front unique-indeks. **MVP-1 (#2443)** lukket gjenstående gap — feed-generator, kanal-mapping, sync-status. **Avvis-varsel (#2455)** når Amazon/Google avviser et produkt. **POS-PWA (#2456)** offline barcode-cache + tydeligere offline-banner. **E2E-tester (#2457)** for multi-channel-salg. **TikTok Marketing API-publisher (#2378)** for annonser. | TikTok Shop / Pinterest / Meta Shop full social commerce (utover annonser), Etsy/Komplett-konnektorer, Kiosk-modus, CommentSold-konkurrent til Bambuser. |
| **C. PIM + DAM** | **MVP-1 levert (#2439)**: master-produkt-versjonering, kanal-mapping (norsk → Amazon/Google felt-skjema), AI-smart-tagging på DAM, feed-generator (Google Shopping XML, Meta CSV), approval-workflow (kladd → review → publisert). Bygger på `products.brand_id` + `tenant_id`-backfill fra multi-tenant-bootstrap. | Variantmatrise med per-variant SKU/EAN-bulk-redigering, AI-oversettelse av produkttekst på tvers av språk, dypere DAM-rights-håndtering (lisens, utløp). |
| **D. B2B-funksjonalitet** | **D1+D3 Pris-resolver**: `unified_price_lists` (#2375, #2410–#2412) — én sannhetskilde for B2C/B2B/abo/kampanje/wholesale, bak `UNIFIED_PRICING_ENABLED`-flagg. Legacy `price_lists`/`b2b_price_lists` slettet (#2412). **D4 Kreditt-sjekk**: Bisnode-adapter + Experian/Lindorff-skjelett, cache-TTL, override-policy (stub kun i dev), audit-logg, `evaluateCreditForOrder` strammer admin-grensen (#2377). **MVP-1 (#2441)**: RFQ→tilbud-flyt, multi-currency i pris-listene, checkout-gates for kreditt-krav. **B2B-login (#2453)** på storefronten. **Profit Engine fase 1–3**: kost-stack, faktisk margin-snapshot pr. ordre, LTV/kampanje-tak/B2B-tilbuds-bygger. | D2 Bedriftskontoer-UI med flere innkjøpere og kjøps-godkjennings-hierarki, D6 kontrakts-pris-volum-trapper med tracking, RFQ→tilbud PDF-utsending m/ branding, forfalls-pipeline (purring + inkasso-eksport). |
| **E. Booking, events, tjenester** | — Ikke startet. | Hele kategorien gjenstår. |
| **F. Membership + paid community** | **MVP-1 levert (#2442)**: medlemskaps-tier (gratis/basic/premium/VIP) på `shared/schema/membership.ts` (#2299), innholds-gating på artikler/video, betalingsflyt mot Stripe (Vipps i pipeline #2449). Eksisterende abo-engine for fysiske produkter er urørt. | Forum/community (Discourse/Discord-integrasjon), donor-management for non-profit, gifting/transfer av medlemskap, Vipps-recurring-flyt fullført (#2449). |
| **G. Søk + anbefalinger** | **MVP-1 levert (#2444)**: Typesense-oppsett, did-you-mean (stavekorreksjon + fuzzy match), click-tracking pr. query, syncer fra produkt-master. Bygger på utvidet `search_analytics_events` (`query_id`/`took_ms`/`had_typo_correction`/`device_class`/`from_query`/`session_id`/`visitor_id` + indekser). | G3 synonym-ordbøker per språk + bransje (UI-editor), G4 recommendation engine ("kjøpt sammen", "personlig for deg"), G5 A/B-rammeverk for relevans-tuning, G6 merchandising-regler (boost/bury). |
| **H. CDP** | **MVP-1 levert (#2440)**: formell event-stream (Track/Identify/Page) + audience-export utgående til Meta/Google/TikTok/Klaviyo. Customer-Hub utvidet: identity-graph, segmenter/RFM, sammenslåing av duplikat-kunder med to-stegs bekreftelse + Vitest-lås (#2386, #2421), notater + tidslinje-kommentarer med tråder/edit-locks/@mentions/conflict-banner (#2419, #2420, #2429), kunde-aktivitetslog, IDOR-vern (#2433). | Unified Profile API for tredjeparts-apper, drag-drop segment-builder utover dagens, predictive scoring utover RFM (churn-ML, neste-kjøp-modell — #2359/#2361 lagt fundament), full event-explorer-UI. |
| **I. Helpdesk + live chat** | **MVP-1 levert (#2445)**: tickets fra e-post/chat i én innboks, SLA-policy, tildeling, menneske-handoff fra Orb. **Knowledge base + Orb auto-svar (#2466)** på selvbetjenings-FAQ. **CSAT-pakke**: undersøkelse ved ticket-close (#2465), agentens daglige flater viser CSAT (#2472), personlig snitt øverst i innboks (#2479), varsel ved lav CSAT 1–2 (#2480), påminnelse hvis ikke besvart (#2471), integrasjonstest for dispatch (#2473). | Live-chat-widget på storefront-fronter (utover admin-innboks), macros + svarmaler-bibliotek, eskalerings-regler på SLA-brudd, integrasjon mot sosiale medier (Instagram/Facebook DM). |
| **J. Compliance + tilgjengelighet** | Eksisterende `consent_log`, audit-logger på tvers (utvidet med human-pass-rollback, B2B-credit-checks, cross-org-access, IDOR-avslag #2433). | GDPR DSR-flow (eksport/sletting), full cookie-banner-orchestrator, WCAG-skann av storefronts, data-residency-valg, DPA-håndtering. |
| **K. Mobile + native-app-backend** | — Push-infrastruktur (VAPID) finnes, ikke device-registry. | Hele kategorien gjenstår. |
| **L. Tax + multi-currency** | Norsk MVA via Tripletex-konnektor (#2376 — ekte API m/ token-cache, retries, idempotens). **Multi-currency i pris-lister** levert som del av B2B MVP-1 (#2441). | Tax-engine for utland (Avalara/TaxJar-stil), EU OSS, multi-MVA pr. land, tolldeklarasjon CN22/CN23, valuta-konvertering på storefront-laget. |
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
Gjør plattformen utvidbar uten at vi koder alt. Task #2764: sikkerhets-policy + datalag + admin-flate levert; runtime gated bak `APP_MARKETPLACE_ENABLED` til policy er signert. Se `docs/architecture/22-app-marketplace-policy.md` og `docs/utvidelser/N-app-marketplace.md`.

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

## 6. Strategiske beslutninger (besluttet mai 2026)

1. **BaaS vs ferdig admin-UI** → **Begge**. MatrixCORE leverer både public API-laget og ferdig admin-UI. Adminen er én av flere klienter mot API-laget; tenanter som vil bygge eget UI kan gjøre det, men får admin-shell på kjøpet.
2. **Vertikaler mot SaaS-markedet** → **Alle**. DTC e-handel, B2B, klinikker/booking, fysisk retail og medlemskaps-org skal støttes. Konsekvens: kategori E (Booking/events), F (Membership), B5 (POS) og D (B2B) prioriteres for ekte SaaS-readiness, ikke bare for våre egne fronter.
3. **App-marketplace (kategori N)** → **Ikke nå**. Parkeres inntil videre. Sikkerhetsmodell for tredjeparts-kode er for stor en innsats før kjerne-produktet er bredt nok.
4. **Orb-rekkevidde** → **Admin-only + kundeservice-bistand**. Orb forblir admin-assistent og førstelinje i Helpdesk-innboksen (Kategori I). Ingen end-customer-fasade på storefronts. Konsekvens: ressurser til Orb går til kundeservice-flow, ikke storefront-widget.
5. **Pris-modell mot SaaS-kunder** → **Marginpåslag på AI + per-modul månedlig pris**. AI-bruk faktureres med margin oppå rå-kost (ikke pure pass-through). Hver modul (BaaS, PIM, Søk, B2B, Helpdesk, Booking, Membership, POS) har egen månedlig modul-pris. Konsekvens: kategori O (Observability) må levere **cost-attribution per tenant per AI-funksjon** før prismodellen kan håndheves — det blir en blokkerer for SaaS-launch.

---

## Anbefaling

**Tier 1-status (mai 2026):** 4 av 5 leveranser er MERGED — Public API (#2438), PIM (#2439), Søk-Typesense (#2444), Multi-currency (del av #2441). Gjenstår: **GDPR DSR-flow** (juridisk krav før første eksterne SaaS-kunde).

**Tier 2-status:** B2B-modul (#2441) og Helpdesk (#2445) MERGED. Multi-channel (#2443) og CDP (#2440) MERGED. Recommendation engine (G4) er eneste ikke-startede Tier 2-leveranse.

**Neste prioriteringer basert på beslutningene over:**

1. **GDPR DSR-flow** — siste Tier 1-blokker, juridisk krav for SaaS-launch.
2. **Cost-attribution per tenant** (Kategori O) — forutsetning for å kunne fakturere marginpåslag på AI og per-modul.
3. **Kategori E (Booking/events)** — eneste store gap som blokkerer "alle vertikaler"-løftet.
4. **Recommendation engine (G4)** — siste manglende Tier 2-bit, høy effekt på konvertering.
5. **Kategori K (Mobile-app-backend)** — åpner native-app-bygging (delvis krav for "alle vertikaler").
6. **Kategori M (Marketplace/multi-vendor)** — krevd hvis vi vil dekke mediator-virksomheter under "alle vertikaler"-løftet.

**Eksplisitt nedprioritert:**
- Kategori N (App marketplace) — parkert (Q3).
- Orb storefront-fasade — droppet (Q4); Orb-budsjett går til Helpdesk-utvidelser.
