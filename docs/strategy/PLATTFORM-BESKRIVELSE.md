# Plattformbeskrivelse — Konsernets tre stack-er og felles grunnfjell

> **Formål med dette dokumentet:** Gi en grundig, teknisk-funksjonell beskrivelse av *hva vi faktisk har bygd og bygger* — på tvers av MatrixCore (D2C e-handel), Invoyo (B2B faktura/inkasso) og LeadEasy (B2B sales/CRM-OS med Markato som BSP). Forretningsplanen (`MATRIXCORE-TWILIO-FORRETNINGSPLAN.md`) svarer på *hvorfor* og *hva er pengene*. Dette dokumentet svarer på *hva er produktet og hvordan henger det sammen*.
>
> **Tone:** Skeptisk-realistisk. Vi beskriver det som faktisk er bygd, ikke ambisjoner. Når noe er stub, halvferdig eller planlagt — sier vi det.
>
> **Målgruppe:** Konsern-styre, ny CTO/teknisk DD, integrasjonspartnere, og oss selv om seks måneder.

---

## Innholdsfortegnelse

1. [Konsern-oversikt — én setning per komponent](#1-konsern-oversikt)
2. [De tre plattformene — kort sammenligning](#2-de-tre-plattformene)
3. [Konsernets merkeportefølje (kjørende på MatrixCore)](#3-merkeporteføljen)
4. [Felles grunnfjell (Identity Graph, Comms-bus, AI-brain)](#4-felles-grunnfjell)
5. [MatrixCore — detaljert modulkatalog](#5-matrixcore-detaljert)
6. [Invoyo — detaljert modulkatalog](#6-invoyo-detaljert)
7. [LeadEasy + Markato BSP — detaljert modulkatalog](#7-leadeasy-detaljert)
8. [Datamodell og persistens](#8-datamodell)
9. [AI-stacken — modeller, providere, kostnadskontroll](#9-ai-stacken)
10. [Compliance, sikkerhet, fraud](#10-compliance)
11. [Tech-stack og driftsmodell](#11-tech-stack)
12. [Hva er IKKE bygd (åpen ærlig liste)](#12-ikke-bygd)

---

<a id="1-konsern-oversikt"></a>
## 1. Konsern-oversikt — én setning per komponent

```
┌─────────────────────────────────────────────────────────────────────┐
│                       KONSERNETS HOLDING                            │
│                  (Norske-Handel AS / søsterselskaper)               │
└──────────────┬──────────────────┬─────────────────┬─────────────────┘
               │                  │                 │
        ┌──────▼──────┐    ┌──────▼──────┐   ┌──────▼──────┐
        │ MatrixCore  │    │   Invoyo    │   │  LeadEasy   │
        │   (D2C)     │    │ (B2B fakt.) │   │ (B2B CRM)   │
        └──────┬──────┘    └─────────────┘   └──────┬──────┘
               │                                     │
               │                              ┌──────▼──────┐
               │                              │  Markato    │
               │                              │  (BSP/WA)   │
               │                              └─────────────┘
               │
   ┌───────────┼─────────────┬──────────────────┐
   │           │             │                  │
┌──▼───┐  ┌────▼────┐  ┌─────▼─────┐    ┌───────▼──────┐
│ Vita │  │ Virena  │  │  Nordic   │    │  Eksterne    │
│ Pura │  │ NO + SE │  │  Refined  │    │  kunder      │
│ (5×) │  │skincare │  │jerngryter │    │ (PaaS-mode)  │
└──────┘  └─────────┘  └───────────┘    └──────────────┘
```

**Tre plattformer, ett selskap:**
- **MatrixCore** — Multi-front D2C e-handelsplattform. Driver konsernets egne merker pluss eksterne PaaS-kunder.
- **Invoyo** — B2B-plattform for faktura, purring, inkasso, regnskap. Egen kundebase.
- **LeadEasy** — B2B sales/CRM-OS: lead-håndtering, deal rooms, sequences, conversation intelligence.
- **Markato** — LeadEasys WhatsApp Business Solution Provider (Tech Provider). Eier selve Twilio/WhatsApp-relasjonen og kommunikasjonsmarginen.

**Konsernets egne brands (alle på MatrixCore):**
- **Ditt Selskap** (paraplymerke for kosttilskudd, 5 sub-merker):
  - Ditt Produkt (beta-karoten)
  - Royal Burner (vekttap)
  - OptiSleep (søvn)
  - Alpha Man (menn)
  - Nova Dea (kvinner)
- **Virena** — skincare, separate fronter for Norge og Sverige (`virena.no`, `virena.se`).
- **Nordic Refined / jerngryter.no** — kjøkken/støpejern, levert via Norske-Handel AS.

---

<a id="2-de-tre-plattformene"></a>
## 2. De tre plattformene — kort sammenligning

| Aspekt | MatrixCore | Invoyo | LeadEasy |
|---|---|---|---|
| **Domene** | D2C e-handel | B2B faktura/inkasso/regnskap | B2B sales/CRM |
| **Sluttbruker** | Forbruker (kjøper) | SMB-bedrifter (utstedere + debitorer) | Sales reps + RevOps |
| **Kjernedata** | Ordrer, kunder, abonnement, varekatalog | Fakturaer, debitorer, betalinger, KID, NS 4102 | Leads, accounts, deals, kontakter, samtaler |
| **Twilio i dag** | SMS (transaksjonell + marketing) | SMS (purrevarsler), e-post via Resend | WhatsApp via Markato BSP, SMS, e-post |
| **AI i dag** | Orb AI assistant, content gen, ad creatives, fraud scoring | Lite AI per nå (mest regelmotor) | Conversation Intelligence, Selger-Copilot, signal-respons |
| **Multi-tenant?** | Ja — `fronts`-tabell, hver front sin domain/branding | Ja — utsteder-tenants | Ja — workspace per kunde |
| **Modenhetsfase** | Produksjon (driver konsernets merker + ~tidlige PaaS-kunder) | Produksjon | Produksjon (avanserte funksjoner allerede) |

**Prinsippet:** De tre er separate produkter med separate prismodeller. Felles grunnfjell (Identity Graph, comms-bus, brain) deles uten å smelte produktene sammen.

---

<a id="3-merkeporteføljen"></a>
## 3. Konsernets merkeportefølje (kjørende på MatrixCore)

### 3.1 Ditt Selskap — paraply-modell

Fem sub-merker som deler:
- **Felles checkout** (Vipps, Klarna, Stripe, Kustom, BNPL).
- **Felles abonnementsmotor** med pause/skip/cancel via Min Side.
- **Felles fraud-scoring** og atferds-engine.
- **Felles content-pipeline** (Autopilot, Article Hub, Quality Gate).
- **Felles AI-tone og brandbook** med per-sub-merke overstyringer.

Hvert sub-merke har egen front i `fronts`-tabellen, eget tema, egne kampanjer, egen ad-partner-portal. Hver front kan ha egne WooCommerce-credentials (fallback i miljøvariabler).

### 3.2 Virena — multi-marked

- `virena.no` — norsk marked, NOK, Vipps som primær.
- `virena.se` — svensk marked, SEK, Klarna som primær, Swish-støtte planlagt.
- Felles produktkatalog, lokaliserte beskrivelser via i18n-tabellen.
- Egne fraktadaptere per marked (PostNord NO/SE, Bring NO).

### 3.3 Nordic Refined / jerngryter.no

- Annerledes enn supplements: bredere katalog, ikke abonnement-tungt.
- Levert via Norske-Handel AS (operativt morselskap for fysisk varelogistikk).
- Tester hypotesen "kan MatrixCore drive en ikke-supplement, ikke-abonnement, ikke-skjønnhet vertikal?". Foreløpig: ja, med justeringer i produktblokker og varianthåndtering.

### 3.4 Eksterne PaaS-kunder

Tidlige eksterne kunder kjører på samme `fronts`-modell. Multi-tenant-isolasjon: row-level filtrering på `frontId` overalt i admin-API-et, separat brandbook, separate WooCommerce/PSP-credentials per front.

---

<a id="4-felles-grunnfjell"></a>
## 4. Felles grunnfjell

Det som binder de tre plattformene sammen *uten* å gjøre dem til ett produkt.

### 4.1 Identity Graph — én kunde-id på tvers

**Implementasjon:** `server/services/identity-graph.ts`. Tre-veis match:

```
MatrixCore.customer  ←──── tlf E.164 ────→  Invoyo.debtor
        │                                          │
        │            epost (lowercased)            │
        └──────────────────────┬───────────────────┘
                               │
                       org.nr (B2B)
                               │
                     LeadEasy.contact / account
```

**Hva graph-en faktisk gir:**
- En forbruker som blir B2B-lead får sin D2C-historie synlig i LeadEasy (med samtykke).
- Et inkassosak-debitornummer i Invoyo blokkerer ikke automatisk D2C-konto, men flagger den i fraud-scoringen.
- Konsern-attribusjon: én ad-spend-krone i Meta sees i alle tre systemene.

**Realisme-disclaimer:** Graph-en eksisterer som tabell og resolver. Cross-system-flyten er på vei — ikke alle koblinger er live i produksjon ennå.

### 4.2 Comms-bus (`@konsern/comms`) — planlagt

Felles utgående kommunikasjonsmotor. I dag finnes separate dispatchers:
- `server/services/sms/dispatcher.ts` (MatrixCore).
- `server/services/email/dispatcher.ts` (MatrixCore).
- LeadEasy har egen multi-kanal-sekvensmotor.
- Invoyo har egne purrekanaler.

**Mål:** Én bus med:
- Felles suppression-lister (Task #634 la til `sms_suppressions` for STOP/21610).
- Felles templating (MatrixCore har allerede admin-redigerbare SMS- og e-postmaler — Task #633).
- Felles DLR-håndtering (Twilio status callbacks, Resend webhooks).
- Felles audit-logg per kunde via Identity Graph.

### 4.3 AI-brain (`@konsern/brain`) — felles modell-tilgang

Implementasjon: `server/services/ai-provider.ts` + `server/services/ai-budget.ts` + `server/services/ai-prompts-store.ts`.

- **Modell-routing:** Anthropic Claude (primær for skriving), OpenAI GPT-4o (multimodal/vision), TensorFlow.js (lokal scoring), ml-kmeans (klyngeanalyse).
- **Budsjettkontroll:** Hver tenant har et månedlig AI-budsjett. `ai-budget.ts` registrerer hver kall, blokkerer ved overskridelse.
- **Prompt-versjonering:** Prompts lagres i DB med versjonshistorikk; AI-stemme-overstyringer har audit-logg med rollback (Task #625).
- **Identity Graph-anriket kontekst:** AI-kall får konsern-bred kundeprofil som kontekst når relevant.

### 4.4 Konsern-Bundle pris-modell

~24.990 NOK/mnd for full stack (MatrixCore + Invoyo + LeadEasy + Markato BSP). Per-plattform kjøp tilgjengelig. Dette er beskrevet i forretningsplanen; her bare nevnt for kontekst.

---

<a id="5-matrixcore-detaljert"></a>
## 5. MatrixCore — detaljert modulkatalog

MatrixCore er den mest modne av de tre plattformene og har klart flest moduler. Vi går gjennom dem kategori-vis.

### 5.1 Multi-front-arkitektur

**Tabell:** `fronts` i `shared/schema/fronts.ts`. Hver rad = én butikk.

**Per front:**
- Domene / sub-domene.
- Aktiv tema (fra `themes`-tabellen).
- WooCommerce-credentials (fallback til miljøvariabler hvis tomme).
- PSP-konfig (Vipps, Klarna, Stripe, Kustom — toggles per front).
- Brandbook v2-referanse.
- Feature-toggles (`server/services/front-features.ts`).
- Ad-tracking-config (Meta Pixel, GA4, TikTok pixel — `server/routes/admin-tracking-config.ts`).
- Cookie-banner-konfig (kategorier, scripts).
- Locale + currency.

**Front-resolver:** `server/services/front-resolver.ts` mapper innkommende host → frontId. Brukes både i public storefront og i admin-skopet API.

**Cross-front:**
- `server/routes/cross-front-publishing.ts` — publiser samme artikkel/kampanje til flere fronter.
- `server/services/cross-front-auto-repush.ts` — auto-repush ved endringer.

### 5.2 Storefront-stack

**Pakke:** `packages/storefront-sdk/` + `artifacts/storefront-royal-tan/`.

- **Build-tid:** Vite-bygg lager hashet entry-bundle; **runtime-config injiseres av Express** ved request. Dvs. samme bygde dist kan peke på forskjellige admin-URL-er uten ny build (verifisert med ende-til-ende-test, Task #577).
- **SPA-fallback:** Express serverer index.html med `injectRuntimeConfig` for ukjente ruter — **ikke** `res.sendFile()` (det ville fryse `window.__MATRIXCORE__`).
- **Bootstrap:** `STOREFRONT_BOOTSTRAP_ADMIN_URL` env-variabel definerer hvilken admin storefronten prater med.
- **MCP-klienter:** `mcp_clients`-tabell — programmatisk tilgang til catalog/cart/checkout med scopede tokens (`catalog.read`, `cart.write`, `checkout.write`).

### 5.3 Admin (NerveShell / MatrixCORE)

**Routing:** `client/src/pages/admin/_routes.ts` + shell-layout i `_shell.tsx`. Wouter-basert.

**Hovedseksjoner i sidebar:**
- **HJEM** — Dashboard pulse, AI-puls, hjemskjerm-oppsett (per rolle, valgfritt per bruker).
- **ORDRER** — Liste, detalj med shipment + return-håndtering, refunds, e-post-varslingsstatus-pille (Task #630).
- **KUNDER** — Customer Hub: 360°-profil, ordrehistorikk, tracking-tidslinje, kommunikasjonslogg, AI-anbefalinger.
- **PRODUKTER + LAGER** — `inventory-v2.ts`, varianter, lager-til-front-koblinger.
- **INNHOLD** — Article Hub, content plans, kampanjer, autopilot.
- **MARKED** — Creative Studio, ad-partner-portal, attribusjonsmotor.
- **CHECKOUT** — Provider-konfig, BNPL, gavekort, lojalitet, rabattkoder.
- **AI** — Orb AI-konfig, AI-stemme-editor med versjonshistorikk og rollback (Task #625), Visibility Dashboard.
- **DRIFT** — Driftsko-alerts, drift-konsoll, drift-backup, income forecast.
- **KONTO** — SMS-maler (Task #633), e-post-maler, brukere, invitasjoner, konsern-roller.
- **KOBLINGER** — Tracking-veiviser med test-historikk (Task #712), kustom-webhook-konfig, integrasjons-mappings.

**Skopet og autorisasjon:**
- `requireAdmin` middleware på alle admin-ruter.
- `frontscope`-autorisasjon på alle ruter som skriver per-front-data (testet eksplisitt — `admin-modules-frontscope-authz.test.ts`, `inventory-v2-frontscope-authz.test.ts`).
- Multi-front-admin: én bruker kan ha tilgang til mange fronter med ulike roller per front.

### 5.4 Innholdsmotor

**Article Hub** (`server/routes/article-hub.ts`):
- Artikkel-CRUD, status-flow (draft → review → approved → published).
- Quality Gate: AI-drevet kvalitetskontroll med konfigurable terskler.
- Quality alerts og statistikk-dashboards.

**Content Autopilot** (`server/routes/autopilot.ts` + `content-autofill.ts`):
- Konfigurerbar pipeline: tema-input → outline → utkast → bilder → publisering.
- Per-front og per-sub-merke pipeline-konfig.
- Bruker felles AI-brain med per-front prompt-overstyringer.

**Article-to-Campaign**: artikkel kan auto-fødes til en landingsside-kampanje (Task #733 — auto-tilskriv riktig front).

**Content Intelligence** (`content-intelligence.ts`): NLP-analyse av artikler, tema-clustering med ml-kmeans, foreslåtte vinkler.

**Content Experiments** (`content-experiments.ts`): A/B-tester på overskrifter, hero-bilder, CTA. A/B-vinner-logikk har dedikert test-dekning (Task #865 in progress).

### 5.5 Marked / Creative Studio

**Creative Studio** (`server/services/ads-creative-service.ts` + `routes/creative-studio.ts`):
- AI-generert annonse-creative: tekst-varianter + bilde-varianter.
- Brand-konsistens via Brandbook v2.
- "Creative Intelligence Engines" — AI-rangering av creative basert på historisk performance.

**Ad-partner-portal** (`server/routes/ads-partner-reports.ts`):
- Ekstern portal for partnere/affiliates.
- Tracking, brand gallery-tilgang, performance-rapporter.
- Affiliate-kommisjoner (`affiliate-commission-service.ts`).

**Brand Gallery / Brandbook v2** (`server/routes/brandbook.ts`):
- Visuell merkevareforvaltning: farger, fonter, logoer, malverk.
- Eksport til SDK / partner.
- Visual Engine V2 — AI-drevet visuell konsistens-sjekk.

**AI Visibility Dashboard** (`server/routes/ai-visibility.ts`):
- Sporing av merkevare-omtale i LLM-svar (ChatGPT, Perplexity, Claude).
- "Hvor ofte nevnes vi i svar på relevante prompts?"

### 5.6 Kunde-Hub og Kunde-portal

**Customer Hub** (admin-side):
- 360°-profil per kunde.
- Ordrehistorikk + RFM/CLV-segmentering (`server/services/analytics-advanced-service.ts`).
- Tracking-tidslinje (poll fra PostNord/Bring, `tracking-poller`).
- Kommunikasjonslogg (alle SMS/e-post inn og ut, Task #1349 i pipeline for re-bestillings-SMS).
- AI-anbefalinger (next-best-product, retention-risiko).

**Min Side / `/min-side`** (kunde-portal):
- Abonnement: pause, skip, cancel.
- Ordrehistorikk.
- Returer (`/api/customer-portal/returns`).
- Adresseendring.
- Samtykker (cookie + marketing).

### 5.7 Orb AI-assistent

**Implementasjon:** Chat-grensesnitt i admin (`server/routes/chat.ts` + `command-chat.ts` + `kaptein.ts`).

- "Kaptein"-modus: AI som snakker for merkevaren med konfigurerbar stemme.
- AI-stemme-overstyringer per front (Task #625 ga audit/rollback).
- Verktøy-bruk (function calling) inn i admin-API-et: bestill rapporter, juster konfig.
- Brukes også til kundeservice-svar-utkast.

### 5.8 Behavioral Fraud Engine

**Mappe:** `server/services/behavior-engine/`.

- **Profile Builder:** samler browser-signaler (TLS-fingerprint, canvas, fonter, timing).
- **Signature Matcher / Promoter:** matcher signatur mot kjente fraud-mønstre, promoterer nye mønstre til signaturer.
- **Composite scorer:** kombinerer regel- og ML-signaler.
- **Supervised Trainer:** lærer fra bekreftede fraud-saker (chargebacks, manuelle flagg).
- **Rule Evaluator:** konfigurerbare regler per front.

Engine-en kjører ved checkout og blokkerer/flagger transaksjoner basert på score. Admin-UI: `server/routes/admin-fraud-behavior.ts`.

### 5.9 Satisfaction-survey-system

**Implementasjon:** `server/routes/admin-surveys.ts`, `admin-survey-approvals.ts`, `admin-survey-report.ts`.

- Visuell builder for surveys (NPS, CSAT, fritekst).
- AI-assistert spørsmåls-design.
- Approval-kø for UGC (kundens fritekst-svar før de vises som testimonials).
- Belønning: gavekort utstedt fra `gift-card-balance-service.ts`.
- Innsikts-aggregator: NPS-trend, snitt, konvertering (test-dekning Task #856).
- Per-produkt/SKU-trend i pipeline (Task #871).
- CSV-eksport (Task #872).

### 5.10 iPaaS workflow-bygger

**Tabeller:** `automation_flows`, `automation_runs`. Routes: `automation-suggestions.ts`, post-run-suggestions i `services/automation/`.

- Visuell trigger-action-condition-bygger.
- Triggere: ordre opprettet, abonnement-cancel, fraud-flagg, tracking-event, etc.
- Actions: send SMS/e-post, oppdater tag, kall webhook, kjør AI-prompt.
- Run-historikk + failure-streak-deteksjon.
- AI-foreslåtte automatiseringer basert på data-mønstre.

### 5.11 Replenishment + Re-bestillings-motor

**Implementasjon:** `server/services/reorder-pattern-detector.ts` + `routes/admin-reorder-invitations.ts` + `admin-replenishment.ts`.

- Detekterer kunders bestillings-rytme.
- Sender re-bestillings-invitasjoner (e-post + nå også SMS, Task #807).
- Opt-out separat fra andre varsler (Task #1348 i pipeline).
- Logges i kommunikasjons-historikken (Task #1349).

### 5.12 Sjekkout og betaling

**Adaptere:** `server/services/payments/`:
- `vipps-adapter.ts` + `vipps-billing-adapter.ts` + `vipps-senere-adapter.ts` (BNPL).
- `klarna-adapter.ts`.
- `stripe-adapter.ts` + `stripe-billing-adapter.ts`.
- `kustom-adapter.ts`.

Felles registry (`registry.ts`) + payment-event-bus (`payment-event-bus.ts`) for normaliserte hendelser. Webhook-håndterere per provider med signaturverifisering.

**BNPL-policy** (`bnpl-config.ts` + `routes/bnpl.ts`): regler for når BNPL er tilgjengelig, basert på beløp, kunde-historikk, fraud-score.

**Checkout-migration**: trygg switch mellom providers med pre-check og rollback (test-dekning Task #756, sikkerhetsguards Task #1350).

### 5.13 Frakt og tracking

**Adaptere:** `server/services/shipping/` (PostNord, Bring).
- Konsolidert `shippingService.getTracking()` + `createLabel()`.
- Felles `ShippingError`-typer for konsistent feilhåndtering.
- `carrier_state`-felt på shipments/withdrawals: `label_issued_stub`, `label_failed`, `in_transit`, `received`, etc.

**Tracking-poller** (`server/services/threepl/tracking-poller.ts`): periodisk poll, dedup på `(subjectType, subjectId, rawId)`, speiler events til både normalisert tabell og JSONB-liste på shipments. Test-dekning per scenario (Task #632).

**Returer / withdrawals** (`server/routes/customer-portal.ts` + `withdrawals-admin.ts`): kunde-initiert retur, label-generering, status-flow inkl. failure-handling med admin-retry (Task #626).

### 5.14 Regnskap, finans og avstemming

**Mapper:** `server/services/accounting/`, `routes/accounting-admin.ts`, `accounting-reports.ts`, `finance-reconciliation.ts`.

- NS 4102-kontoplan-strukturen.
- KID-genering for utgående krav.
- 3PL-integrasjon for fysisk varelogistikk-avstemming.
- Income-forecast (`income-forecast.ts`) — tidsserier, holt-winters/regression-eksperimenter.
- Drift-backup (`drift-backup.ts`).

### 5.15 SMS, e-post og varslinger

**SMS-stack:**
- `dispatcher.ts` med E.164-formatering, suppression-sjekk (`sms_suppressions`-tabell, Task #634), DLR-håndtering.
- Admin-redigerbare maler (`sms_templates`-tabell, `routes/sms-templates.ts`, Task #633).
- 7+ SMS-typer: ordrebekreftelse, frakt-klar, tracking-oppdatering, retur-klar, re-bestilling, kald invitasjon, transaksjonell.

**E-post-stack:**
- Resend som primær provider (`@replit/javascript_resend`).
- Outbox-mønster (`email_outbox`) med kind, related-id, leveringsstatus (sent/delivered/bounced/complained).
- Webhook fra Resend (`RESEND_WEBHOOK_SECRET`-verifisert).
- Admin-redigerbare maler.
- Push-varsler via Web Push (`VAPID_*`-keys).

### 5.16 Driftsko og observability

- **Driftsko-alerts** (`routes/driftsko-alerts.ts`): real-time varsler om kritiske systemhendelser.
- **AI-puls** (`routes/ai-pulse.ts`): kjøres automatisk hver morgen (Task #618), gir admin AI-genererte handlingspunkter; historikk lagres (Task #619); scoring testet (Task #620).
- **Dashboard-puls** (`dashboard-pulse.ts`): live KPI-stream til admin-hjem.
- **Drift-konsoll**: feature-flags, jobb-registry, manuell trigger av jobs.

### 5.17 Konsern-funksjoner i MatrixCore-admin

- **Konsern-roller**: én bruker, mange fronter, ulike roller per front.
- **Bulk-aktivering**: aktiver alle features en front halter på (Task #725).
- **Lager-til-front-kobling**: testdekning (Task #737) for at koblingen ikke kan brytes.
- **Cross-front content-publishing**.

---

<a id="6-invoyo-detaljert"></a>
## 6. Invoyo — detaljert modulkatalog

> Invoyo er separat plattform med egen kodebase. Her beskrevet på samme detaljnivå som MatrixCore for konsern-helhet.

### 6.1 Kjerne-domener

- **Utstedere (Issuers):** SMB-bedrifter som sender fakturaer.
- **Debitorer:** Mottakere av fakturaer (B2B og B2C).
- **Fakturaer:** UBL/PEPPOL-kompatible.
- **Krav:** Forsinkede fakturaer, purringer, inkassosaker.
- **Betalinger:** KID-matching mot bank.

### 6.2 Funksjoner

- **Fakturering:** PDF + EHF (Elektronisk Handelsformat) + e-post + brev.
- **Purreflyt:** konfigurerbar — antall dager, tonalitet, kanaler (e-post → SMS → brev).
- **Inkasso-overføring:** automatisk eller manuell trigger.
- **NS 4102-bokføring:** kontoplan, MVA-rapportering, hovedbok-eksport.
- **Avstemming:** bank-import, KID-matching, manuell overstyring.
- **Debitor-historikk:** total eksponering, betalingsmoral-score.
- **Rapporter:** aldersanalyse, MVA-grunnlag, forfallsoversikt.

### 6.3 Hva Twilio-stacken gir Invoyo

- **Smarte purrekanaler:** SMS-purring (allerede der), WhatsApp-purring (ny via Markato BSP).
- **Two-way conversation:** debitor svarer "kan jeg dele opp?" → AI-utkast for utsteder.
- **Voice IVR:** automatisert oppringning på ekstreme purringer.
- **Felles suppression:** STOP fra debitor i Invoyo registreres også i konsernets felles `sms_suppressions`.

### 6.4 Identity Graph-bidrag

Invoyos debitor-database er konsernets sterkeste signal for B2B-betalingsmoral. Når en MatrixCore-front aktiverer faktura-betaling, kan fraud-engine sjekke om debitor har dårlig historikk i Invoyo.

---

<a id="7-leadeasy-detaljert"></a>
## 7. LeadEasy + Markato BSP — detaljert modulkatalog

LeadEasy er den mest avanserte av plattformene på AI-fronten i dag (CI, copilot, signal-respons er allerede bygd).

### 7.1 Kjerne-domener

- **Workspace:** tenant-isolasjon per kunde-organisasjon.
- **Accounts:** B2B-selskaper man selger til.
- **Contacts:** personer i accounts.
- **Leads:** ikke-kvalifiserte interessenter.
- **Deals:** aktive salgsmuligheter med pipeline-stages.
- **Activities:** møter, samtaler, e-poster, WhatsApp-meldinger.

### 7.2 Conversation Intelligence

- Opptak/transkribering av samtaler.
- AI-analyse: emosjon, talk-ratio, neste-steg-utvinning.
- Coaching-hint til selger.
- Søk på tvers av samtaler.

### 7.3 Selger-Copilot

- "Hva sier jeg neste gang?"
- Kontekst-anriket fra Identity Graph (D2C-historie hvis relevant).
- E-post-utkast, WhatsApp-utkast, oppfølgingsforslag.

### 7.4 Multi-kanal-sekvensmotor

- Bygg sekvens: WhatsApp → e-post → SMS → manuell oppgave.
- Per-stage timing og betingelser.
- Pause på respons (alle kanaler).

### 7.5 Deal Rooms

- Delt arbeidsrom mellom selger og prospekt.
- Dokumenter, video-pitches, kommentarer.
- Tracking: hvem så hva, når, hvor lenge.

### 7.6 Signal-respons

- Eksterne signaler (jobskifte på LinkedIn, web-besøk, e-post-åpning, dokumentsignering, etc.).
- Regelmotor: "hvis prospekt åpner pris-side 3 ganger på 7 dager → varsle eier".
- AI-prioritering: hvilke signaler er mest verdt å handle på i dag.

### 7.7 Renewal Radar

- For kunder med abonnement-deal-typer.
- Tidlig varsling om churn-risiko.
- Auto-skapte renewal-deals X dager før utløp.

### 7.8 Markato — BSP-laget

**Hva en BSP er:** WhatsApp Business Solution Provider. Sitter mellom Meta/Twilio og sluttkunde, eier nummer-provisjonering, malgodkjenning, fakturering.

**Markato gir LeadEasy:**
- Eierskap til Twilio/WhatsApp-marginen (vi kjøper engros, selger detalj).
- Egen mal-katalog og godkjenningsflyt.
- Multi-tenant nummer-håndtering.
- Forretningsmessig: konsernet *eier* CPaaS-marginen, ikke bare videre-fakturer den.

### 7.9 Hva Twilio-stack-utvidelsen gir LeadEasy

LeadEasy har allerede mye. Utvidelsen handler om:
- Bredere kanal-portefølje (RCS, voice).
- Felles brain (`@konsern/brain`) gir CI-modeller mer treningsdata på tvers av konsernet.
- Identity Graph: leads i LeadEasy får automatisk kontekst hvis de finnes som kunder i MatrixCore eller debitorer i Invoyo.

---

<a id="8-datamodell"></a>
## 8. Datamodell og persistens

### 8.1 Database

- **PostgreSQL** for alt (Drizzle ORM).
- Schema-filene ligger i `shared/schema/` per domene: `orders.ts`, `content.ts`, `fronts.ts`, `system.ts`, etc.
- Migrasjoner i `migrations/` (SQL-filer, kjøres av drizzle-kit).
- `npm run db:push` for dev (kan være interaktiv — bruk `scripts/db-push-noninteractive.sh` for CI).
- Cross-process cache-invalidering via PostgreSQL `NOTIFY/LISTEN` (`CACHE_TRANSPORT`).

### 8.2 Schema-prinsipper

- **Multi-tenant:** alle per-front-tabeller har `frontId` med RLS-lignende app-level filtrering.
- **Audit-spor:** kritiske endringer (AI-stemme, feature-flags, checkout-providers) lagrer historikk i system_settings JSONB-arrays eller dedikerte history-tabeller (`tracking_test_results`, voice-override-history).
- **Idempotens:** outbox-mønster for SMS/e-post med unike kombinasjoner av (relatert_id, kind).
- **`updatedAt`-konvensjon:** de fleste tabeller har `updatedAt` — men ikke `orders` (kjent gotcha).

### 8.3 Cache-lag

- In-memory per-prosess cache.
- PostgreSQL NOTIFY for invalidering på tvers.
- `server/routes/admin-cache-stats.ts` for synlighet i admin.

### 8.4 Integrasjonsdata

- **WooCommerce:** primær varekatalog-kilde for noen fronter. Credentials per front (fallback: env). Sync-jobber i `server/services/woocommerce.ts`.
- **PSP-data:** speiles til lokale tabeller for rapportering, men provider er sannhets-kilde for transaksjoner.
- **Carrier-data:** speiles til `shipment_tracking_events` med dedup på `rawId`.

---

<a id="9-ai-stacken"></a>
## 9. AI-stacken — modeller, providere, kostnadskontroll

### 9.1 Providere

| Provider | Modeller brukt | Hva til |
|---|---|---|
| Anthropic | Claude Sonnet/Haiku | Skriving, lange dokumenter, redigering, Orb AI |
| OpenAI | GPT-4o | Multimodal (vision), funksjon-kall, fallback |
| TensorFlow.js | Egne små modeller | Lokal scoring (fraud, replenishment) |
| ml-kmeans | — | Klyngeanalyse (segmentering, content-clustering) |
| Replit AI | (proxy) | Dev-time tooling |

### 9.2 Hvor AI brukes (ikke uttømmende)

- Innhold: artikkel-utkast, headline-varianter, meta-tags, intern-lenke-forslag.
- Annonser: Creative Studio, copy-varianter, bilde-generering.
- Kunde: next-best-product, retention-risiko, segmentering.
- Drift: AI-puls (handlingspunkter), automation-suggestions.
- Fraud: composite scoring, signatur-promotering.
- Salg (LeadEasy): conversation intelligence, copilot.
- Visuelt: Visual Engine V2, Creative Intelligence.
- Søk-synlighet: AI Visibility Dashboard.

### 9.3 Kostnadskontroll

- `server/services/ai-budget.ts` — månedlig budsjett per tenant.
- Hver kall registreres med tokens + estimert kost.
- Soft-block ved 80%, hard-block ved 100% (med admin-overstyring).
- Per-modell-routing: bruk billigere modell der mulig.

### 9.4 Prompt-styring

- Sentralt prompt-store (`ai-prompts-store.ts`).
- Versjonering med rollback.
- Per-front overstyringer (AI-stemme).

---

<a id="10-compliance"></a>
## 10. Compliance, sikkerhet, fraud

### 10.1 GDPR

- **Samtykke-logg:** `consent_log` med unike indekser per (kunde, front) og (visitor-hash, front) for nåværende samtykke.
- **DSAR (Data Subject Access Request):** `routes/dsar-admin.ts` — eksport og sletting på forespørsel.
- **Cookie-banner:** kategorier, scripts aktiveres per kategori (Task #1356 i pipeline). CSV-eksport (Task #1359-1360).
- **Suppression-lister:** felles på tvers av kanaler.

### 10.2 Sikkerhet

- **Admin-autentisering:** `requireAdmin` på alle admin-ruter, sterk auth (TOTP planlagt).
- **Frontscope-autz:** testet eksplisitt — admin kan ikke lese andre fronters data.
- **Webhook-signaturer:** verifisert for Resend, Twilio, Stripe, Vipps, Klarna, Kustom.
- **Secrets:** håndteres via Replit secrets, aldri commited.
- **MCP-tokens:** scopede, kortlevde for storefront-tilgang.

### 10.3 Fraud

- Behavioral engine (beskrevet i §5.8).
- BNPL-policy med per-front-justeringer.
- Cross-platform-signaler via Identity Graph (kommer).
- Manuell review-kø for grenseflagg.

---

<a id="11-tech-stack"></a>
## 11. Tech-stack og driftsmodell

### 11.1 Frontend

- React 19, TypeScript.
- Vite 7 build.
- Tailwind CSS v4 + shadcn/ui.
- TanStack React Query for server-state.
- Wouter for routing.

### 11.2 Backend

- Node.js + Express + TypeScript.
- Drizzle ORM + PostgreSQL.
- Zod for validering (med drizzle-zod).
- Remotion + fluent-ffmpeg for video.

### 11.3 Eksterne integrasjoner

- **Twilio** — SMS, voice, planlagt RCS/WhatsApp via Markato.
- **Resend** — transaksjonell e-post.
- **WooCommerce** — varekatalog (per front).
- **PSP-er** — Vipps, Klarna, Stripe, Kustom.
- **Carriers** — PostNord, Bring (`POSTNORD_API_KEY`, `BRING_API_*`).
- **Anthropic + OpenAI** — AI.
- **Web Push** — push-varsler (VAPID).

### 11.4 Drift

- **Replit Deployments:** primær hosting.
- **Workflows:** `npm run dev`, `npm run build`, `npm run typecheck`, `npm run db:push`, `bash scripts/run-tests.sh`.
- **Vite HMR disablet** for WebSocket-kompatibilitet (gotcha fra replit.md).
- **Post-merge setup:** `scripts/post-merge.sh` kjører drizzle-kit push automatisk etter task-merger.
- **Monorepo-struktur:** `client/`, `server/`, `shared/`, `packages/`, `artifacts/`.

### 11.5 Test-strategi

- `bash scripts/run-tests.sh` kjører backend + storefront.
- `node:test + tsx` for backend.
- `vitest` for storefront og frontend.
- DB-availability-guards i integration-tester (auto-skip uten DATABASE_URL).
- Frontscope-autz-tester på alle multi-tenant-ruter.
- E2E for kritiske bytter (storefront ↔ admin, checkout-provider-switch).

---

<a id="12-ikke-bygd"></a>
## 12. Hva er IKKE bygd (åpen ærlig liste)

Like viktig som å beskrive det som finnes, er å være tydelig på hva som *ikke* er der ennå:

### Ikke bygd / under arbeid

1. **Felles `@konsern/comms`-bus som modul.** I dag er dispatchers separat per plattform. Suppression-listen er felles (på vei). Maler og audit-logger er fortsatt per-plattform.
2. **Identity Graph fullt live i alle flyter.** Tabellen og resolver finnes, men ikke alle integrasjonspunkter konsumerer graph-en ennå.
3. **WhatsApp via Markato BSP i MatrixCore.** I dag bruker MatrixCore SMS via Twilio direkte. Ruting via Markato (for konsern-margin) er planlagt.
4. **Voice/IVR-stack.** Ingen Twilio Voice-integrasjon ennå. Roadmap.
5. **RCS.** Ikke startet.
6. **Cross-platform fraud-signaler i sanntid.** Invoyo-debitor-flagg påvirker ikke MatrixCore-checkout automatisk per nå.
7. **Konsern-bred analytics-cube.** Hver plattform har egne dashboards; konsern-rolling-up er manuell.
8. **Multi-region failover.** Single-region drift på Replit.
9. **TOTP/SSO på admin.** Bruker/passord i dag.
10. **Sann SOC 2 / ISO 27001-sertifisering.** Praksis er i tråd, dokumentasjon ikke ferdig.

### Bevisste valg om å *ikke* gjøre

- **Vi bygger ikke om LeadEasy-funksjoner i MatrixCore.** Conversation Intelligence, Copilot, Sequences, Deal Rooms, Signal-respons konsumeres fra LeadEasy via `@konsern/brain` og `@konsern/comms` når de trengs i e-handel-kontekst.
- **Vi bygger ikke en konsern-monolitt.** Tre plattformer forblir tre produkter med tre prismodeller.
- **Vi bygger ikke vår egen LLM.** Vi rute-r mellom Anthropic og OpenAI med kostnadsstyring.
- **Vi bygger ikke vår egen carrier.** Adaptere mot PostNord/Bring + 3PL.

---

## Oppsummering — én side

MatrixCore er en multi-front D2C-plattform i produksjon, med tung AI-integrasjon (Orb AI, Creative Studio, Visibility Dashboard, Brain), full fraud-engine, abonnement-styring, multi-PSP-checkout, multi-carrier-frakt, regnskaps-grade finansmodul, iPaaS workflow-bygger, og admin-redigerbart kommunikasjons-malverk med audit. Det driver konsernets egne brands (Ditt Selskap paraply med 5 sub-merker, Virena NO+SE, jerngryter.no) og åpner for eksterne PaaS-kunder.

Invoyo og LeadEasy er separate produkter med egne kundebaser, men deler grunnfjellet: Identity Graph for kunde-id på tvers, AI-brain for modell-tilgang og kostnadskontroll, og en planlagt felles comms-bus.

Markato BSP er det forretningsmessig avgjørende laget som gjør at konsernet *eier* CPaaS-marginen istedenfor bare å videre-fakturere den.

Det vi har bygd er solid, det vi mangler er ærlig listet, og strategien for å integrere det med Twilio-stacken er beskrevet i `MATRIXCORE-TWILIO-FORRETNINGSPLAN.md`.
