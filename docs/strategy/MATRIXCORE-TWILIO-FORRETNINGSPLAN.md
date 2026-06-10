# Strategisk analyse: Konsern-stack + Twilio
## Forretningsplan for et nordisk holdingselskap som eier både plattformene OG merkene som kjører på dem

> Konsernet eier tre **plattformer**: **MatrixCore** (D2C e-commerce PaaS), **Invoyo** (B2B-faktura/EHF/inkasso), og **LeadEasy** (B2B salgs-/CRM-OS, med **Markato** som WhatsApp-BSP).
>
> Konsernet eier også (minst) tre **merkeporteføljer** som *allerede kjører på MatrixCore som fronter*:
> - **Ditt Selskap** — kosttilskudd-paraply med Alpha Man, Nova Dea, Ditt Produkt, Royal Burner, OptiSleep (5 sub-merker)
> - **Virena** — prisvinnende norsk-utviklet hudpleie/skincare, allerede i drift i Norge (virena.no) og Sverige (virena.se)
> - **Nordic Refined** — premium kjøkkenredskap/støpejernsgryter (jerngryter.no), levert via Norske-Handel AS
>
> Det betyr at **MatrixCore er allerede produksjonsbevist på minst 7 fronter, tre kategorier (supplements, skincare, cookware) og to markeder (NO+SE)** — før vi i det hele tatt har solgt det til en ekstern merchant. Vi er vår egen største kunde, og det er en strategisk fordel som er sjelden å se utenfor Amazon (AWS) og Shopify (Shop App).
>
> Spesielt viktig: **LeadEasy har allerede bygget store deler av det Invoyo-rapporten foreslo at "Invoyo Engage + Connect" skulle bli** — Conversation Intelligence, Selger-Copilot, multi-kanal sekvenser med SMS/WhatsApp/voice som likeverdige kanaler, Deal Rooms, signal-respons, renewal-radar, Markato BSP. Det betyr at MatrixCore Engage og Connect (§4–§5) i stor grad blir et arbeid med å *konsumere LeadEasy-motoren i en B2C-kontekst*, ikke å bygge fra null. Og Ditt Selskap/Virena/Nordic Refined blir de første merchants som ruller dem ut — i drift hos konsernet før de selges til eksterne.

---

## 1. Hva MatrixCore faktisk er (re-forankring)

Før vi snakker om Twilio: la oss være ærlige om hva vi faktisk har bygget. Etter en gjennomgang av kodebasen (~120 ruter, ~100 services, ~150 admin-sider, 6 schema-domener, 5 hubs i NerveShell):

**Det MatrixCore er i dag (faktisk):**
- En **multi-tenant e-commerce PaaS** med én delt backend og N uavhengige fronter (Ditt Produkt i dag, men arkitekturen er bygget for partnere/private-label).
- Kjernen er produktlivssyklusen: katalog → checkout → ordre → fulfillment (Bring/PostNord) → retur → lojalitet/abonnement → reorder/replenishment.
- En **global kundegraf** uten `frontId` på `customers` — vi vet hvem en person er på tvers av merkevarer (svindel, LTV, identitet).
- Et **AI-tungt produksjonsapparat**: Orb-assistent (GPT-4o + 18 tools + voice), Bilde-AI 2.0, Kreativt Verksted, Brandbook v2, AI Visibility-dashboard, Visual Engine V2, content pipeline med kvalitets-gate, replenishment-prediksjon, RFM/CLV-segmentering.
- En **operativ runtime** som faktisk kjører: SmsFlows, AutomationFlows, content-pipelines og report-definitions har real runners (Task #636), ikke bare CRUD-skall.
- Integrasjoner allerede satt opp: Twilio (SMS), Resend (e-post), Vipps ePayment+Recurring, Klarna v3, Stripe, Bring, PostNord, Shipmondo, WooCommerce, Shopify, OpenAI, Anthropic, MCP.

**Det MatrixCore *kan* bli hvis vi tenker bredere:**

Dagens posisjonering er allerede ambisiøs ("MatrixCORE Admin"), men i praksis selger vi i dag *ett* merke: betakaroten.plus / Ditt Produkt. Den faktiske produktoverflaten er imidlertid bygget som en *plattform* — multi-front, partner-portal, admin-policy-lag. Hvis vi tar Twilio-stacken på alvor, går vi fra:

> *"Ditt Produkts interne admin-system pluss en frittstående annonsepartner-portal"*

til:

> *"MatrixCore — operativ-OS for nordiske D2C-merker som vil drive katalog, kommunikasjon, marketing og kundeservice fra ett sted"*.

Det er en mye større TAM, mye høyere ARPU per merchant-front, og det utnytter alt vi allerede har bygget (Orb, Brandbook, Visual Engine, Creative Intelligence, fronts-modellen) som differensiator framfor som internt verktøy.

Dette er den strategiske dreiningen jeg ser. Resten av dokumentet er *hvordan*.

---

---

## 1.5 Konsern-merkevareporteføljen — vi er vår egen største MatrixCore-merchant

### 1.5.1 Hva konsernet faktisk driver i dag (utenom plattformene)

| Merke | Kategori | Sub-merker / SKU-familier | Markeder | Bor på |
|---|---|---|---|---|
| **Ditt Selskap** | Kosttilskudd (D2C subscription) | **Alpha Man** (menn), **Nova Dea** (kvinner), **Ditt Produkt** (beta-karoten/soltan), **Royal Burner** (vekttap), **OptiSleep** (søvn) | NO (utvidelse SE/DK mulig) | MatrixCore (5 fronter under én paraply) |
| **Virena** | Beauty & Skincare (prisvinnende norsk-utviklet, dyretest-fri, hypoallergen, alkoholfri) | Ansiktskremer, ansiktsmasker, eksfoliering, selvbruning, applikatorer, hudpleie, kits/gavesett | **NO + SE** (multi-marked allerede i drift) | MatrixCore (2 fronter, samme merke, ulikt marked) |
| **Nordic Refined** | Premium kjøkkenredskap/cookware (støpejernsgryter, "Røros Grytesett" som flagskip) | Gryter, panner, sett | NO | MatrixCore (jerngryter.no), levert via Norske-Handel AS |

**Det er minimum 7 D2C-fronter, 3 kategorier og 2 markeder i drift på MatrixCore *i dag*.** Det er mer multi-front-aktivitet enn de fleste eksterne kunder vi vil selge til vil ha de første 12 månedene.

### 1.5.2 Strategiske konsekvenser

Dette endrer hvordan vi snakker om plattformen, hvordan vi bygger den, hvordan vi prises den, og hvor sterk Identity Graph blir:

**A. MatrixCore er produksjonsbevist *kategori-agnostisk***

Det viktigste salgsargumentet mot Shopify/Centra/Brink er ikke "vi har Vipps". Det er:

> *"Vi driver tre helt forskjellige kategorier — kosttilskudd som krever abonnement og replenishment, hudpleie som krever fancy bilder og prøvepakker, og støpejernsgryter som krever frakt-spesifikasjoner og høy enkeltpris — på samme stack. Hvis du har et nordisk D2C-merke i en hvilken som helst kategori, har vi sannsynligvis allerede løst problemet du sitter med."*

Konkurrenter har ofte *demoer*. Vi har *referanser i drift*. Det er forskjellen mellom å bli evaluert og å bli kjøpt.

**B. Ditt Selskap-paraply-modellen er en mal for andre merchants**

Ditt Selskap kjører 5 sub-merker (Alpha Man, Nova Dea, Ditt Produkt, Royal Burner, OptiSleep) som hver har egen front, eget visuelt språk, egen målgruppe — men deler backend, lager, abonnement-modell, og *cross-front kundegraf*. En kunde som kjøper Ditt Produkt og Alpha Man er én kunde i graf-modellen.

Dette er en pakke-modell vi kan selge: *"Bygg en merkevareportefølje som Ditt Selskap — én ryggrad, mange merker, én lojalitets-økonomi."* Eksterne merchants som driver flere submerker (vanlig i kosmetikk, kosttilskudd, mat) får en ferdig-konstruert modell.

**C. Virenas NO+SE-drift beviser multi-marked-funksjonalitet**

Vi har allerede løst lokal valuta, lokal frakt, lokal språk, lokale samtykke-regler for både NO og SE for samme merke. Det er en stor jobb for konkurrenter. Vi har den i drift. Andre merchants som vil utvide til SE/DK/FI får en testet vei.

**D. Identity Graph blir trent på rik konsern-data, ikke på ekstern merchant-data**

Det største problemet med Identity Graph i de fleste systemer er at hver merchant er en datasilo — du har ikke nok signaler til å trene matching-modellen, og du må be om kunders tillatelse til å koble på tvers. **Vi har full tillatelse innenfor konsernet** (vi eier merkene), og vi har 7+ fronter med overlappende kunder å trene på:

| Cross-front-mønster vi kan observere internt | Hva det lærer oss |
|---|---|
| Person kjøper Ditt Produkt (Ditt Selskap) → 6 mnd senere abonnement på OptiSleep | Cross-sell innenfor paraply-merke virker — modell for andre paraply-merchants |
| Person kjøper Virena hudpleie → kjøper også Ditt Produkt (begge "ta vare på utseendet") | Kategori-overlapp supplements↔skincare — verdifull for cross-kategori-anbefalinger |
| Person kjøper Nordic Refined Røros Grytesett → høy enkeltpris, ingen reorder på 2 år | "High-value, low-frequency"-modell for andre cookware/durables-merchants |
| Person kjøper Virena i NO → flytter til SE → fortsetter på Virena.se | Multi-marked-overgangs-mønster — vi vet hvordan å håndtere en kunde som flytter |
| Person bestiller Royal Burner (vekttap) → Alpha Man (menn) → samme husstand | Husstands-graf — markedsføring til "samme adresse" på tvers av sub-merker |

Dette er **trening uten ekstern merchant-tillatelse**, som gir oss en moden modell før vi noensinne ber Klaviyo-kunder om data.

**E. Konsernet har egen test-bench for hver MatrixCore-funksjon**

Når vi bygger MatrixCore Engage (§4) eller Connect (§5), trenger vi ikke spørre eksterne merchants om de vil være beta-testere. Vi:
1. Ruller ut til Ditt Produkt (lavest risiko, vi kjenner kundene)
2. Justerer basert på faktiske resultater
3. Ruller ut til de andre Ditt Selskap-merkene
4. Justerer for kategori-forskjeller via Virena
5. Stress-tester for høy-pris/lav-frekvens via Nordic Refined
6. Først *deretter* selger vi til eksterne

Dette er en kvalitets-syklus konkurrenter må kjøpe ekstern beta-tilgang for å få. Vi har den gratis.

**F. Eierskaps-margin på CPaaS for konsern-egne merker går rett til bunnlinja**

Hver SMS, WhatsApp og voice-minutt Ditt Selskap/Virena/Nordic Refined sender via konsern-Twilio betales internt — marginen vi ville tatt fra en ekstern merchant beholder vi. Dette finansierer MatrixCore-utvikling fra dag 1. Det er en intern subsidie som gjør at vi kan ta lengre tid på å vokse den eksterne merchant-basen uten å brenne kapital.

### 1.5.3 Hva vi *ikke* skal gjøre med konsern-merkene

| Idé | Anbefaling |
|---|---|
| Bruke konsern-merkene som "case studies" uten å spørre | **Forsiktig.** Ditt Produkt-kunder forventer ikke å bli en del av en MatrixCore-pitch. Bruk anonymiserte tall og pattern-snippets, eller spør spesifikt før vi bruker en ekte case-historie. |
| Behandle konsern-merkene gratis på MatrixCore | **Nei.** Intern fakturering må skje (selv om den er konsern-intern bokført) — ellers får vi feil enhets-økonomi-tall når vi skal sammenligne med eksterne merchants. |
| Bygge MatrixCore-funksjoner som *bare* passer Ditt Selskap/Virena/Nordic Refined | **Nei.** Hver ny funksjon må passere "ville en hypotetisk ekstern merchant betalt for dette?"-testen før den merges. Konsern-merkene er beta-testere, ikke spec-eiere. |
| Smelte Ditt Selskap sub-merkene til ett merke | **Nei.** De er bygd separat fordi de adresserer ulike målgrupper. Konsern-fordelen er at de deler backend, ikke at de deler frontfasade. |
| Markedsføre "MatrixCore" som "stacken som driver Ditt Selskap" som hovedpitch | **Nei.** Pitch handler om hva vi kan gjøre for *dem*, ikke om hva vi har gjort for oss. Bruk konsern-driften som *bevis*, ikke som *budskap*. |

---

## 2. Twilio-stacken kartlagt mot MatrixCore

| Twilio-produkt | Hva det er | Hva vi har i dag | Hva det åpner for MatrixCore |
|---|---|---|---|
| **Programmable Messaging** | Outbound SMS, regional routing, leveringsbekreftelser, statusCallback | `server/services/sms/dispatcher.ts` med `sms_outbox`, idempotens via UNIQUE-indeks, samtykke-sjekk mot `consent_log`, speiling til `sms_log`/`communication_log`. Brukt for OTP, fraktlapp-varsel (Task #629), abandoned cart, replenishment | Bredde: alle tx-SMS pluss kampanje-utsending med samme samtykke- og idempotens-disiplin. Marketing-SMS som førsteklasses kanal i Marked-hubben. |
| **Conversations API** | Stateful, multi-party, multi-channel tråder (SMS / WhatsApp / web chat / in-app) med ett `conversationSid` per kunde-tråd | Ingenting — `communication_log` er en flat audit-logg, ikke en tråd-modell | **Stort.** Én levende samtaletråd per kunde *per front*, på tvers av kanaler. Dette er fundamentet for "Inbox" og for at både Orb-agent og menneske-agent ser samme historikk. |
| **Voice (Programmable)** | Inn/utgående anrop, IVR, opptak, transkripsjon, real-time media streams | Orb har voice via OpenAI Realtime API (`/ws/orb-realtime`), men kun *intern* admin-bruk. Ingen utgående/innkommende kunde-voice. | Generell kundeservice-voice (returer, faktura-spørsmål, abonnement-endring, vinn-tilbake-ringing). Stor uutnyttet kanal — særlig for D2C-merker hvor en telefon fra "merkevaren" har høy relativ verdi. |
| **Studio** | Visuell flow-bygger (drag-drop) for samtale-/melding-flyter | Vi har egen `automation_flows` med visuell node/edge-bygger (xyflow) og runner som faktisk eksekverer (Task #636). | Behold vår — ikke embed Studio. Men *importer* Studio-flow-templates som ferdige starters i vår bygger ("velkomst-serie", "appointment reminder", "auto-responder"). Marketplace-vinkel. |
| **Flex + Copilot** | Skybasert kontaktsenter med AI-assistanse for menneskelige agenter | Partner-portal og Kunde-Hub har deler av et agent-skrivebord (kunde-360, ordrehistorikk, RFM, kommunikasjons-tab) men ingen live-samtale-overføring | Oppgrader Kunde-Hub til ekte "Agent Workspace" — lytt på Conversations, AI-foreslåtte svar fra Brandbook + voice_knowledge_base, sentiment-warning, auto wrap-up. **Bygg eget — ikke embed Flex** (Flex er priset for enterprise, vi bygger for nordisk SMB-storefront). |
| **SendGrid + AI features** | E-post med send-time-optimering, emnelinje-A/B, deliverability AI, marketing campaigns, transactional templates | Resend brukt transaksjonelt (`email_outbox`). Marketing-e-post er gjort lett-vekt via `automation-email.ts`. | **Hybrid:** behold Resend transaksjonelt (det fungerer, det er billig), legg SendGrid på toppen for marketing-kampanjer + AI-funksjoner (send-time, subject-A/B, deliverability). Ikke migrer alt — la dem leve side om side. |
| **Engage / Customer Engagement Platform (CDP)** | Customer Data Platform (Segment-arvet), real-time profiler, journey orchestration | Vi har Kunde-Hub (360°), RFM, CLV, replenishment-prediksjon, behavior-engine, attribusjon. **Vi har faktisk halvparten av en CDP allerede.** | Vi bygger *ikke* om hele CDP-stacken på Engage. Vi pakker det vi har som "MatrixCore Profil" og bruker Engage-mønsteret (real-time event bus + segments + journeys) som referanse-arkitektur. Selger mot merchants som "Kunde-360 med journey orchestration", ikke "CDP" (overhypet term i SMB-Norden). |
| **Content API** | Sentralisert template-håndtering på tvers av kanaler (særlig WhatsApp template approval) | Vi har `email-templates-defaults.ts`, `sms-templates-defaults.ts`, og Brandbook v2 (11 seksjoner inkl. tone-spektrum + kanal-kort). | Konsoliderer mot Twilio Content API for de kanalene som krever sentral godkjenning (WhatsApp utility/marketing/auth templates). Brandbook v2 forblir den *redaksjonelle* sannheten; Content API er *leveransesannheten*. |
| **WhatsApp Business / Tech Provider Program** | BSP-status — vi kan provisjonere WABA for andre bedrifter via embedded flow | Ingenting | **Strategisk topp 1.** Som plattform for andre fronter er WhatsApp Tech Provider den eneste måten å gjøre WhatsApp til et 1-klikks-onboarding for hver ny merchant-front. Konkurrenter krever 2-3 ukers Meta-onboarding per merchant — vi gjør det på minutter. Se §5. |
| **Spoke (Twilio-oppkjøp 2024)** | AI-kunnskapsmotor som lærer av interne samtaler og surfacer svar | Vi har `voice_knowledge_base`, `voice_tactics`, `voice_conversation_analyses`, `voice_prompt_suggestions`, pgvector-embeddings, Brandbook v2. | Vi har faktisk **mer rå kunnskaps-infrastruktur enn Spoke** — men spredt på flere systemer. Konsolider til én "MatrixCore Brain" som både Orb (admin-copilot) og kundeservice-agent leser fra. Self-learning loop: hver løste support-samtale foreslås som ny KB-entry. |
| **SaaS Partner Program** | Twilio bygger partner-økosystem for vertikale SaaS-er | Ikke partner i dag | Søk Twilio Build Partner (gratis) → Tier 2/Gold når vi når CPaaS-volum-terskelen. Gir co-marketing, redusert pricing (volum-rabatt går rett i marginen vår), tidlig tilgang til funksjoner. |

---

## 3. Den nye forretningsplanen — fem produktlinjer

Forretningen utvides fra dagens *de facto* "ett-merkes-admin" til en flerlinjet plattform. De *eksisterende* tre linjene (Storefront, Innhold, Marked) er *allerede* bygd som plattform-funksjonalitet i NerveShell — vi har bare ikke pakket dem som separate kommersielle linjer. De *to nye* linjene (Engage, Connect) er reell nybygging på Twilio-stacken.

### Linje 1: **MatrixCore Storefront** (eksisterende kjerne)
*Multi-tenant e-commerce med fronts-modell, checkout-pipeline, ordre/fulfillment, retur, abonnement, lojalitet.*

- **Status**: produksjonsmoden. 3 checkout-modus (standard, ett-klikks, abonnement-først), Vipps ePayment+Recurring + Klarna v3 + Stripe, Bring/PostNord-fraktlapper, replenishment-prediksjon (Task #818), retur via PostNord/Bring med automatisk label-issue.
- **Kommersielt**: per-front månedsabonnement + per-ordre-fee.
- **Posisjonering**: *"Nordisk Shopify-erstatter for D2C-merker som vil eie sin egen kunde-data og ikke betale Shopify per transaksjon."*

### Linje 2: **MatrixCore Innhold + Visibility** (eksisterende kjerne)
*Content pipeline (brief → generering → kvalitet → publisering), Brandbook v2, Visual Engine V2, AI Visibility-dashboard, Article Hub, GEO-optimering.*

- **Status**: produksjonsmoden, brukes daglig på Ditt Produkt. Bilde-AI 2.0 med kritiker-AI og embedding-dedupe er en reell moat.
- **Kommersielt**: add-on til Storefront, prises per produsert artikkel + AI-credits.
- **Posisjonering**: *"En innholdsavdeling i abonnement — fra keyword research til publisert artikkel med matchende bilder og målbar AI-synlighet."*

### Linje 3: **MatrixCore Marked** (eksisterende, men under-monetisert)
*Kampanje-Hub, Annonse-DNA, Creative Intelligence, Driftsoversikt-Sankey, partner-portal.*

- **Status**: bygd, men i dag brukt internt + for én partner-portal. Kommersielt potensial er ikke utnyttet.
- **Kommersielt**: pakke som performance-marketing-modul med per-spend-fee eller fast månedlig.
- **Posisjonering**: *"Kreativ produksjon, attribusjon og partner-tracking i ett — uten å betale 5 forskjellige verktøy."*

### Linje 4 (NY): **MatrixCore Engage** — Kundeengasjement
*CDP-light + multi-kanal kommunikasjon + journey orchestration + marketing automation, bygget på handelsdata.*

- **Twilio-overflate**: Conversations API, SendGrid AI (marketing campaigns), Engage-mønstre, WhatsApp Business via BSP, Content API.
- **Posisjonering**: *"Vi vet alt om kunden din fra første visning til siste reorder. Bruk det — automatisk og compliant."*

### Linje 5 (NY): **MatrixCore Connect** — AI + menneske-kundeservice
*Stemmeagent + chat-agent + menneske-agent-skrivebord, alle med samme Brain.*

- **Twilio-overflate**: Voice (programmable), Flex-mønster (vi bygger eget), Studio (referanse), Spoke-mønster (vi har grunnlaget).
- **Posisjonering**: *"AI tar 80% av kundeserviet, mennesket tar resten — alle ser samme kontekst, samme tone, samme regler."*

### Linje 6 (eksisterende — nå innebygd): **Invoyo** — betaling, faktura, inkasso, B2B-bro
*Konsern-søsterselskapet som vi bygger inn som en innebygd komponent i MatrixCore-tilbudet, ikke en parallell stack.*

- **Twilio-overflate**: deler CPaaS-konto med MatrixCore (volum-rabatt går opp), deler Brain (voice-tactics fra Invoyos inkasso forbedrer Connect's samtale-skill).
- **Posisjonering**: *"Eneste D2C-plattformen i Norden hvor faktura, BNPL, inkasso og B2B-checkout er innebygd — ikke et plugin du må integrere selv."*

### Linje 7 (eksisterende — nå konsern-intern): **LeadEasy** (med Markato som BSP) — B2B salgs- og CRM-OS
*Konsern-søsterselskapet som dekker hele B2B-salgsreisen: Discover → Outreach → Deals → Grow.*

- **Twilio-overflate**: dyp — SMS + WhatsApp + Voice + Conversations API + Content API + SendGrid alt allerede i produksjon (Tasks #817–#821). Markato er BSP for WhatsApp (Tech Provider).
- **Allerede bygget**: Conversation Intelligence (Whisper på NO/SE/DK/EN), Selger-Copilot, Deal Rooms, multi-kanal sekvens-bygger, signal-respons-trigger, renewal-radar, advocacy-loop, Innboks per account.
- **Posisjonering**: *"Eneste nordiske B2B-stack hvor lead-database, multi-kanal outreach, Conversation Intelligence og kunde-pleie ligger i én plattform — på riktig språk."*

§3.5 går dypt i Invoyo som innebygd komponent. §3.6 går dypt i LeadEasy som konsern-motor (og hvordan MatrixCore Engage/Connect plugger inn). §3.7 er konsern-synten. §4–§6 går dypt i de Twilio-spesifikke nye kapabilitetene.

---

## 3.5 Invoyo som innebygd komponent (DYPT — fordi dette er en moat)

**Vi eier begge selskapene. Det er en fordel ingen konkurrent kan kopiere.**

Klaviyo + Shopify er to selskaper som krangler om data-eierskap via API-er. HubSpot + Stripe er løsrevne integrasjoner. Vi eier *begge sider* av kunde-økonomien — handel (MatrixCore) og betaling/faktura (Invoyo). Det åpner for fire ting konkurrenter ikke kan matche:

### 3.5.1 Innebygd betalings- og fakturalivssyklus
I dag har MatrixCore-checkout Vipps + Klarna + Stripe. Det dekker BNPL-segmentet og kortbetaling, men *ikke*:
- **Faktura-checkout** (B2B-vennlig, "send meg faktura med 14 dagers betalingsfrist")
- **EHF-faktura** (offentlig sektor og B2B-krav)
- **Egen inkasso** (ikke selge fordringen til Lindorff/Intrum — beholde kunden)
- **KID + bank-rec + 3PL-matching** (fullstendig regnskaps-flow)

Invoyo har alt dette. Ved å koble Invoyo som en betalings-adapter i MatrixCore-checkout-pipelinen får hver MatrixCore-front:

| Funksjon | Hvem leverer | Aktiveres på |
|---|---|---|
| Vipps ePayment + Recurring | Vipps (allerede) | Standard checkout |
| Klarna BNPL v3 | Klarna (allerede) | Standard checkout |
| Stripe Card / Apple Pay / Google Pay | Stripe (allerede) | Standard checkout |
| **Faktura med 14 dagers frist** | **Invoyo** | **B2B-checkout-modus eller per-kunde-flag** |
| **EHF-faktura til offentlig sektor** | **Invoyo** | **Org.nr-detektering i checkout** |
| **Pre-purring → purring → inkasso** | **Invoyo** | **Automatisk hvis faktura ikke betalt** |
| **Marketplace for fordrings-salg** | **Invoyo** | **Opt-in for merchants som vil selge gamle krav** |

Implementasjon-skisse: ny `invoyo-adapter.ts` i `server/services/payments/`, mønstret etter eksisterende vipps/klarna-adapters. Invoyo-API-en forblir Invoyos, vi kaller den som en hvilken som helst PSP — bare at provisjonering er konsern-internt og marginen blir konsern-marginen, ikke en pass-through-cost.

### 3.5.2 Felles kunde-graf på tvers av B2C og B2B
Dette er den større strukturelle fordelen. I dag har MatrixCore en *cross-front kunde-graf* (Ditt Produkt-kunder uten `frontId` på `customers`-tabellen — vet hvem de er på tvers av D2C-merker). Med Invoyo i samme konsern utvides dette til en **cross-domain kunde-graf**:

```
                  ┌──────────────────────────┐
                  │   Konsern-kundegraf      │
                  │   (ny: identity_graph)   │
                  └────────────┬─────────────┘
                               │
        ┌──────────────────────┼──────────────────────┐
        │                      │                      │
   ┌────┴─────┐          ┌────┴─────┐           ┌───┴────┐
   │ MatrixCore│          │  Invoyo  │           │ Connect│
   │  (D2C     │          │  (B2B    │           │  Brain │
   │   handel) │          │  faktura)│           │  (KB)  │
   └───────────┘          └──────────┘           └────────┘
```

Hva vi vet om hver person/organisasjon:

| Datapunkt | Kun MatrixCore | Kun Invoyo | **Begge (konsern)** |
|---|---|---|---|
| Privatperson kjøper på Ditt Produkt | ✓ | ✗ | ✓ |
| Samme person er daglig leder i en bedrift som faktureres via Invoyo | ✗ | ✓ | **✓ — vi vet det er samme menneske** |
| Bedriften har god/dårlig betalingsadferd hos Invoyo | ✗ | ✓ | **✓ — påvirker kreditt-vurdering når personen handler privat** |
| Personen handler regelmessig på Ditt Produkt (høy LTV) | ✓ | ✗ | **✓ — Invoyo kan tilby bedre B2B-vilkår fordi vi vet personen er pålitelig** |
| Personen er i aktiv inkasso hos Invoyo | ✗ | ✓ | **✓ — MatrixCore Engage skal IKKE sende vinn-tilbake-kampanje (compliance + tone)** |
| Personen er VIP-kunde på MatrixCore | ✓ | ✗ | **✓ — Invoyo kan vise dette i agent-skrivebordet og være mer tålmodig på en purring** |

Konkret produkt: **"Identity Graph"** — ny tabell `identity_graph_nodes` (person-ID/org-nr) + `identity_graph_links` (matcher MatrixCore `customer_id` ↔ Invoyo `debtor_id` ↔ telefon ↔ epost ↔ org.nr-binding), med scoring av match-kvalitet. Begge plattformene leser fra denne grafen, men ingen av dem eier den — den ligger i konsern-laget.

### 3.5.3 Cross-sell innenfor økosystemet — ny inntektslinje
Med Invoyo som innebygd komponent kan MatrixCore tilby:

- **MatrixCore-merchants som vil selge B2B**: "Skru på Invoyo-checkout, send EHF-faktura med ett klikk. Invoyo håndterer purring og inkasso for deg, du beholder kunden." Konsern-merchant tar provisjon på begge sider.
- **Invoyo-kunder (B2B-bedrifter) som vil selge til sluttbruker**: "Bygg en MatrixCore-front på 1 dag, vi kobler Invoyo for B2B-faktura *og* Vipps for B2C på samme checkout."
- **Cross-sell-segmenter i Engage**: "Bedriftskunder som har handlet privat hos våre D2C-merker" (varm liste for B2B-team), "Privatkunder som er ledere i bedrifter med høy Invoyo-kreditt-score" (premium-segment).

Dette er reelle inntektslinjer som ingen konkurrent har, fordi de ikke eier begge sider.

### 3.5.4 Invoyos data forsterker MatrixCore Engage og Connect

| Engage/Connect-funksjon | Hva Invoyo-data legger til |
|---|---|
| Compliant segment-engine | **Ekskluder kunder med aktiv inkasso fra marketing-flows** (hard-regel, ikke valgfri). Ingen ren B2C-plattform har dette signalet. |
| Replenishment-call (VIP-voice) | **Bekreft kreditt-status før call** — ikke ring noen som er i tvist hos Invoyo |
| Vinn-tilbake-kampanje | **Ekskluder personer som har bestridt faktura siste 90d** — bevarer mulig fremtidig relasjon |
| AI-foreslåtte svar i Agent Workspace | **"Denne kunden har 3 åpne fakturaer hos Invoyo, score 7/10 — vær tålmodig"** vises som kontekst |
| Tone-matching i Connect Voice Agent | **Voice-tactics fra Invoyos inkasso-samtaler** (vi har dem i `voice_conversation_analyses`) trener Brain på vanskelige samtaler |
| Cross-sell-trigger | **"Person X er VIP hos Ditt Produkt og daglig leder i bedrift Y som har god kreditt — tilby B2B-pakke"** |
| Risk-scoring i checkout | **Invoyos kreditt-modell** kjøres i bakgrunnen på B2C-checkout for høy-verdi-ordrer (>5000 NOK) |

### 3.5.5 CPaaS-konsern-konsolidering — direkte margin-løft

Når Invoyo og MatrixCore deler:
- **Twilio-konto** (CPaaS-volum-rabatt baseres på *konsern*-volum, ikke per-selskap)
- **WhatsApp Tech Provider-status** (én Meta-onboarding, begge selskaper bruker den)
- **SendGrid-konto** (volum-pricing som over)
- **Anthropic + OpenAI-budsjetter** (ett kontraktsforhold, en rabatt-tier)
- **Resend** (samme)

…får vi 30-50% bedre marginer på CPaaS enn vi ville fått hver for seg. Det er penger som går rett på bunnlinja, og det er en konsern-fordel som ikke kan kopieres uten at noen andre kjøper opp begge typer selskap.

### 3.5.6 Brain-konsolidering — én KB, to forfront-flater
MatrixCore Connect's Brain (KB + Brandbook + tactics + pgvector) er bygget per-front. Invoyos voice-agent har sitt eget tactics-bibliotek for inkasso (regulert, forutsigbart, godt forstått). I konsern-modell:

- Brain blir et eget service-grensesnitt (`@matrix/brain`) som begge plattformene leser fra
- Per-tenant isolasjon beholdes (Ditt Produkt ser ikke en annen merchants KB; Invoyo-debitor X ser ikke debtor Y)
- *Mønster-nivå* læring deles: "Kunde-typer som responderer på vennlig SMS før purring" (anonymisert mønster fra Invoyos inkasso) → forsterker MatrixCore Engage's pre-purring-flow
- Voice-tactics for vanskelige samtaler (sentiment-warning, de-eskalering) trent på Invoyos data → tilgjengelig i MatrixCore Connect Agent Workspace

Dette er konsern-moaten i konkret form: **Brain blir smartere jo mer begge plattformene brukes**, og ingen kan replikere det fordi de ikke har begge dataset-ene.

### 3.5.7 Pricing-implikasjon — Bundle får en sjette komponent
Bundle-pakken (se §9) utvides med Invoyo-checkout som standard-komponent:

> **Bundle (alt)**: Storefront Pro + Innhold Pro + Marked + Engage Pro + Connect Pro + **Invoyo betalingsadapter (faktura/EHF/inkasso/B2B-checkout)** = **9990 NOK/mnd** (~30% rabatt vs sum, og merchant slipper å forholde seg til to vendorer for betaling)

Invoyo-omsetningen som blir rutet via MatrixCore-merchants telles som konsern-omsetning, ikke som ekstern integrasjons-fee. Det er en regnskapsmessig effekt (samme konsern), men også en kommersiell — vi kan tilby Invoyo-funksjonalitet til MatrixCore-merchants til *intern* pris, og være ubrukelig å konkurrere mot på pris.

### 3.5.8 Hva vi *ikke* skal gjøre med Invoyo-eierskapet
For å være ekte skeptisk:

| Idé | Anbefaling |
|---|---|
| Slå sammen kodebasene | **Nei.** To selskaper, to produkter, to release-sykluser. Felles *grensesnitt* (Brain, Identity Graph, CPaaS-konto), ikke felles monolitt. |
| Tvinge MatrixCore-merchants til å bruke Invoyo som eneste PSP | **Nei.** Invoyo er en *opt-in adapter* sammen med Vipps/Klarna/Stripe. Tvang ødelegger fleksibiliteten merchants kommer for. |
| Selge MatrixCore-data til Invoyo for gjeldsvurdering uten samtykke | **Nei.** Identity Graph deles innenfor konsernet, men kun for *operasjonell beslutning innenfor en aktiv kunderelasjon* (compliance + samtykke + GDPR-DPA mellom selskapene). Ikke som datasett til salgs. |
| Bygge Invoyo's UI inn i MatrixCore-admin | **Forsiktig.** Embed via iframe der det gir mening (faktura-status i Kunde-Hub), men ikke kopier hele Invoyo-admin inn — det dobbeltvedlikeholdes. |
| Markedsføre dem som "ett produkt" | **Nei.** To merker, to målgrupper (D2C vs B2B). Konsern-fordelen er bakteppet, ikke salgsfronten. *"MatrixCore med innebygd Invoyo-betaling"* er den riktige formuleringen. |

§4–§6 fortsetter med Engage, Connect og Tech Provider — nå med Invoyo-data og konsern-CPaaS-konto som forsterkere.

---

## 3.6 LeadEasy som konsern-motor (DYPT — fordi MatrixCore Engage og Connect i stor grad er "konsumér LeadEasy", ikke "bygg fra null")

**Det viktigste innsikten i hele dokumentet** er denne: LeadEasy har allerede implementert (Tasks #817–#821) størsteparten av Twilio-stack-utvidelsen jeg foreslo for MatrixCore i §4–§5. Det betyr at §4–§5 må reframes fra "bygg" til "konsumer", med stor reduksjon i estimat og risiko.

### 3.6.1 Hva LeadEasy allerede har bygget som MatrixCore trenger

| MatrixCore-behov (foreslått i §4–§5) | LeadEasy har det allerede | Status |
|---|---|---|
| Multi-kanal sekvens-bygger (e-post + SMS + WhatsApp + voice som likeverdige) | ✓ Sekvens-bygger med `send_email`/`send_sms`/`send_whatsapp`/`voice_task` som likeverdige steg-typer + fallback-per-kanal | Produksjon |
| Conversations API som tråd-modell (én tråd per kunde på tvers av kanaler) | ✓ Innboks er allerede kanal-agnostisk per account | Produksjon |
| Conversation Intelligence (transcription + sentiment + commitments + objections + nextSteps) | ✓ Whisper-pipeline NO/SE/DK/EN + post-call-analyse + førsteklasses datapunkter | Produksjon |
| AI-Copilot (pre-call brief + in-call coaching + auto wrap-up) | ✓ Selger-Copilot drawer med tre faner: Pre-call / Live / Wrap-up | Produksjon |
| Click-to-call + opptak + samtykke-sjekk | ✓ Twilio Voice integrert med per-land-samtykke-modus (notify-only / one-party / two-party / explicit-opt-in) | Produksjon |
| Inbound voice-nummer per agent/workspace | ✓ | Produksjon |
| WhatsApp Business via BSP | ✓ **Markato er BSP** — vi har allerede Tech Provider Program-status under konsern-paraplyen | Produksjon |
| WhatsApp pre-godkjente templates | ✓ Pre-godkjent template-pakke (møte-bekreftelse, deck-deling, oppfølging, intro, signert kontrakt) | Produksjon |
| Signal-respons-trigger (besøk på pris-side → SMS innen 60s) | ✓ | Produksjon |
| Compliance-stack (RFC 8058 List-Unsubscribe, STOP-keyword på SMS, WhatsApp Meta-policy, opt-out per kategori) | ✓ Personal opt-out + List-Unsubscribe + STOP for SMS + WhatsApp-policy | Produksjon |
| CPaaS-budsjett per workspace med 80%/100%-stopp | ✓ | Produksjon |
| CPaaS-kostnadsovervåkning og margin-rapportering i admin | ✓ | Produksjon |
| Visual workflow-builder (xyflow) med dry-run | ✓ Automatiserings-Hub | Produksjon |
| Renewal-radar (120/90/60/30 dagers checkpoints) | ✓ | Produksjon |
| Advocacy / NPS via 1-tap SMS-svar | ✓ | Produksjon |
| Multi-tenant Twilio-credentials per workspace (forberedt for BSP) | ✓ | Produksjon |

**Konsekvens**: MatrixCore Engage og Connect er ikke 8-12 ukers nybygging. Det er 4-6 ukers "pakk LeadEasy-motoren som B2C-tjeneste".

### 3.6.2 Hva som må gjøres for å gjenbruke LeadEasy-motoren i MatrixCore

Tre arkitektur-grep, ingen av dem store:

**A. Pakk LeadEasys multi-kanal-motor som `@konsern/comms`-bibliotek**

Trekk ut det LeadEasy har bygget rundt Twilio Conversations + Content API + multi-kanal-dispatcher som et delt service-grensesnitt:

```
@konsern/comms
  ├── conversations.ts    (én tråd per kunde, kanal-agnostisk)
  ├── dispatcher.ts        (send på e-post/SMS/WhatsApp/voice)
  ├── intelligence.ts      (transcription + sentiment + commitments)
  ├── compliance.ts        (samtykke + STOP + List-Unsubscribe + opt-out)
  └── budget.ts            (per-tenant CPaaS-tak)
```

LeadEasy fortsetter å være primær-konsument; MatrixCore plugger inn samme bibliotek. Ingen av dem eier det — det ligger i konsern-laget.

**B. Pakk LeadEasys Conversation Intelligence som `@konsern/brain`-tjeneste**

Det LeadEasy kaller "Conversation Intelligence" og det MatrixCore har av `voice_knowledge_base`/`voice_tactics`/`voice_conversation_analyses`/Brandbook v2 — slå sammen til ett service-grensesnitt med per-tenant isolasjon. Tre konsumenter:

- **LeadEasy Selger-Copilot** (B2B sales context, batte-cards mot konkurrent, deal-stage-foreslag)
- **MatrixCore Connect Agent Workspace** (B2C kundeservice, ordrestatus, retur, replenishment)
- **Invoyo voice-agent** (B2B inkasso-tactics, regulert)

Per-tenant KB isoleres hardt. *Mønster-nivå* læring deles på tvers (f.eks. "denne typen åpning gir 23% bedre svar-rate" — anonymisert).

**C. Bygg adapter-laget som mapper LeadEasys B2B-konsepter til MatrixCores B2C-konsepter**

LeadEasy har `Lead`, `Account`, `Deal`, `Conversation`, `Signal`. MatrixCore har `Customer`, `Order`, `Subscription`, `CommunicationLog`, `BehaviorEvent`. Mapping er rett frem:

| LeadEasy-konsept | MatrixCore-ekvivalent |
|---|---|
| `Lead` | `Customer` (med `frontId`-binding) |
| `Account` | Cross-front kunde-rollup (vi har det allerede via kunde-grafen uten `frontId` på `customers`) |
| `Deal` | `Subscription` ELLER aktiv kjøps-sesjon ELLER reorder-prediksjon-vindu |
| `Conversation` | Direkte mapping — én tråd per kunde × per front |
| `Signal` | `BehaviorEvent` + replenishment-prediksjon-trigger + cart-abandonment + NPS-svar |
| `renewal_checkpoint` (120/90/60/30 dager) | `subscription_renewal_due` + abonnement-redningsforsøk-flow |
| Selger-Copilot | "Kundeservice-Copilot" — samme drawer-pattern, andre skills |
| Deal Room (kjøper-team-samarbeid) | Trolig N/A for B2C ELLER reframes som "delt handlekurv"/"familie-abonnement-deling" — opt-in fremtidig |

Det meste er én-til-én, særlig Conversation, Signal, Copilot-drawer, sekvens-motor, compliance-stack.

### 3.6.3 Cross-pollinering: hva MatrixCore *gir tilbake* til LeadEasy

Dette er ikke en énveis-relasjon. MatrixCore har deler LeadEasy mangler:

| MatrixCore-kapasitet | Hva LeadEasy får ved å gjenbruke |
|---|---|
| Brandbook v2 (deterministisk tone-of-voice, kanal-kort, distinctive brand assets) | LeadEasy-merchants får brandbook-driven outreach uten å skrive copy fra null |
| Visual Engine V2 + Bilde-AI 2.0 + kritiker-AI | LeadEasy Outreach kan generere on-brand visuals til kampanjer |
| Replenishment-prediksjon-mønster (statistisk modell, ikke regelbasert) | LeadEasy renewal-radar kan styrkes med samme prediksjon-mønster (forutsi cancel før den skjer) |
| Multi-front kunde-graf (`customers` uten `frontId`) | LeadEasy Account-modellen kan koble account-er som rolles opp på tvers av merchant-fronter |
| AI Visibility-dashboard (GEO-optimering for AI-søk) | LeadEasy Discover får ny dimensjon: "Hvor ofte nevnes denne accounten i AI-svar?" |
| Bilde-AI dedupe via embeddings | LeadEasy templates kan unngå at samme kreativ brukes mot samme account to ganger |

Begge plattformene blir bedre i konsern enn hver for seg.

### 3.6.4 LeadEasys data forsterker konsern-Identity Graph (3-veis)

Identity Graph fra §3.5.2 utvides nå til **3-veis** matching: MatrixCore `customers` ↔ Invoyo `debtors` ↔ LeadEasy `leads`/`accounts`/`contacts`, koblet via telefon/epost/org.nr/person-ID.

Hva vi vet om hver person/organisasjon (utvidet fra §3.5.2):

| Datapunkt | Kun ett selskap har det | **Konsern-effekt (alle tre kombinert)** |
|---|---|---|
| Person handler privat på Ditt Produkt | MatrixCore | + LeadEasy vet om personen er beslutningstaker i en account de jobber, + Invoyo vet om personens bedrift har god kreditt |
| Bedrift er aktiv lead i LeadEasy-pipeline | LeadEasy | + Invoyo kan tilby B2B-vilkår basert på pipeline-stage, + MatrixCore vet om beslutningstakere har private kjøp hos D2C-merker |
| Bedrift har dårlig betalingsadferd hos Invoyo | Invoyo | + LeadEasy viser kreditt-warning i Selger-Copilot pre-call brief, + MatrixCore Engage ekskluderer beslutningstakerens private telefon fra outbound voice |
| Person responderer best på WhatsApp (90 d data) | LeadEasy + MatrixCore | + Felles preferanse-modell — kanalvalg-AI lærer på tvers av domener |
| Bedrift er i ekspansjon (Brreg-overvåking i LeadEasy) | LeadEasy | + Invoyo kan tilby utvidet kreditt, + MatrixCore vet at beslutningstakere kan ha større budsjett til premium-kjøp |
| Person har høy NPS hos MatrixCore-merchant | MatrixCore | + LeadEasy advocacy-loop kan trigge B2B-referral-foresørsel |
| Account har lav health-score i LeadEasy | LeadEasy | + Invoyo gir ekstra varsom inkasso-tone, + MatrixCore unngår cross-sell mens situasjonen avklares |

Dette er datamoaten i sin sterkeste form: vi vet ikke bare hvem kunden er, vi vet hvilken *rolle* de spiller i hvilken *relasjon* — privat kjøper, beslutningstaker, betaler, anbefaler — og vi tilpasser tonen, kanalen, tilbudet og compliance-reglene deretter.

### 3.6.5 BSP-status (Markato) — allerede løst

I §6 foreslo jeg "søk WhatsApp Tech Provider-status, lang ledetid". Det er allerede gjort under konsernet — **Markato er BSP**. Det betyr:

- MatrixCore-merchants kan provisjoneres med WABA via embedded flow allerede i dag (når vi bygger adapteren), uten Meta-onboarding-forsinkelse
- Pre-godkjente WhatsApp-templates fra LeadEasy kan portes — D2C-spesifikke templates må selvsagt nye-godkjennes (utility/marketing for "ordrebekreftelse", "fraktlapp klar", "tomt-snart" etc.)
- Volum-rabatten på WhatsApp Conversations regnes på *konsern*-volum, ikke per-selskap — alle tre plattformer får bedre pricing

**Konsekvens for §6**: Tech Provider-strategien forenkles. Vi har den. Vi må bruke den.

### 3.6.6 Cross-sell mellom de tre plattformene — ny inntektslinje

| Konsern-kunde-type | Cross-sell-flow |
|---|---|
| **MatrixCore D2C-merchant som vil starte B2B-salg** | "Skru på LeadEasy → vi importerer eksisterende kunde-base som accounts, du har Discover/Outreach/Deals klart på dag 1" |
| **MatrixCore D2C-merchant som vil ha B2B-faktura-checkout** | "Skru på Invoyo-adapter → faktura/EHF/inkasso klart i samme checkout som Vipps/Klarna" |
| **LeadEasy B2B-kunde som vil bygge D2C-front** | "Skru på MatrixCore → bygg merchant-front på dager, vi kobler eksisterende LeadEasy-Innboks til MatrixCore-kundeservice" |
| **LeadEasy B2B-kunde som vil ha kontrollert inkasso** | "Skru på Invoyo → samme org-nr-binding, automatisk pre-purring → purring → inkasso uten å selge fordringen" |
| **Invoyo B2B-kunde som vil aktivere salg** | "Skru på LeadEasy → Discover viser hvilke av dine debitorer er gode case-historier, og finner like prospekter" |
| **Invoyo B2B-kunde som vil bygge digital salgskanal** | "Skru på MatrixCore → bygg D2C-front for ditt produkt, vi bruker eksisterende Invoyo-betalings-rør" |

Hver cross-sell øker ARPU per konsern-kunde, og hver kombinasjon styrker datamoaten (Identity Graph blir rikere).

### 3.6.7 Pricing-effekt — Konsern-Bundle som ny priskategori

Bundle-pakken (§9) får en konsern-versjon:

> **Konsern-Bundle**: MatrixCore Pro-stack (Storefront+Innhold+Marked+Engage+Connect) + Invoyo betalings-adapter + LeadEasy Sales Suite (10 selger-seter) = **~24.990 NOK/mnd** (~35% rabatt vs sum, og kunden får én faktura, én support-kanal, én Identity Graph)

For typisk nordisk SMB med både D2C-merke og B2B-salg er dette en uten-konkurrent kombinasjon. Klaviyo + Shopify + HubSpot + Lindorff + Outreach.io = 4-5 leverandører, fragmentert data, ingen Identity Graph, USD-pricing. Konsernet leverer alt for ~25k NOK.

### 3.6.8 Hva vi *ikke* skal gjøre med LeadEasy-koblingen

| Idé | Anbefaling |
|---|---|
| Slå LeadEasy og MatrixCore til ett produkt | **Nei.** B2B og D2C har fundamentalt ulike brukere, prismodeller, sales cycles og UI-forventninger. Tre merker, tre produkter, tre release-sykluser, ett delt grunnfjell. |
| Tvinge MatrixCore-merchants til LeadEasy CRM | **Nei.** MatrixCore-merchants har Kunde-Hub som dekker D2C-kunde-360. LeadEasy er for de som vil drive B2B-salg ved siden av. |
| Migrere MatrixCores `customers`-tabell til LeadEasys `Lead`-modell | **Nei.** De er forskjellige fordi de skal være forskjellige. Mapping skjer i adapter-laget, ikke i kjerne-modellen. |
| Vise rå LeadEasy Conversation Intelligence-data i MatrixCore Connect | **Nei.** Per-tenant isolasjon er hellig. Mønster-nivå deling er greit, rå-data er det ikke. |
| Markedsføre konsernet som "ett produkt" | **Nei.** Tre merker, tre nettsteder, tre salgsteam. Konsern-Bundle er for de som *spør* etter alle tre — ikke standard-pitch. |
| Bygge MatrixCore Engage som greenfield når LeadEasy-motoren finnes | **Nei (det er hele poenget med §3.6).** Konsumér LeadEasy-motoren via `@konsern/comms` + adapter-lag. Bygge fra null er sløsing. |

---

## 3.7 Konsern-syntesen — ett OS, tre forfront-flater

Med MatrixCore + Invoyo + LeadEasy i samme konsern, og med Twilio som felles infrastruktur, ser den faktiske arkitekturen slik ut:

```
                  ┌─────────────────────────────────────────────┐
                  │              KONSERN-LAG                     │
                  │  (eies av holding, ikke av enkelt-produkt)  │
                  ├─────────────────────────────────────────────┤
                  │  • @konsern/comms (multi-kanal dispatcher,  │
                  │    Conversations API, Content API,           │
                  │    compliance, budget)                       │
                  │  • @konsern/brain (KB + tactics + Brandbook  │
                  │    + Conversation Intelligence + pgvector)   │
                  │  • Identity Graph (3-veis: customer/lead/    │
                  │    debtor matching via tlf/epost/org.nr)    │
                  │  • Twilio konsern-konto (volum-rabatt 30-50%)│
                  │  • SendGrid konsern-konto                    │
                  │  • Markato BSP (WhatsApp Tech Provider)      │
                  │  • Anthropic + OpenAI konsern-budsjett       │
                  └────────────────┬────────────────────────────┘
                                   │
        ┌──────────────────────────┼──────────────────────────┐
        │                          │                          │
   ┌────┴──────┐            ┌─────┴──────┐            ┌─────┴──────┐
   │MatrixCore │            │  Invoyo    │            │  LeadEasy  │
   │ D2C       │            │ B2B        │            │ B2B        │
   │ e-comm    │            │ faktura/   │            │ salgs-/    │
   │ multi-    │            │ inkasso    │            │ CRM-OS     │
   │ tenant    │            │            │            │            │
   │ fronts    │            │            │            │            │
   └───────────┘            └────────────┘            └────────────┘
   B2C-kjøper               B2B-faktura-mottaker      B2B-prospekt
   privatperson             bedrift                   bedrift
```

**Tre selvstendige produkter, tre merkenavn, tre salgsfronter, én delt motor.**

Dette er hva som gjør konsernet uten konkurrent i Norden:
1. **MatrixCore** alene = nordisk Shopify-erstatter
2. **Invoyo** alene = nordisk faktura/inkasso-spesialist
3. **LeadEasy** alene = nordisk Outreach.io + Gong-erstatter
4. **De tre i konsern, med felles Brain + Identity Graph + CPaaS** = et komplett kunde-OS for hele B2C+B2B-økosystemet til en nordisk SMB-gruppe, til en pris og med en datadybde ingen konkurrent kan matche

Klaviyo + Shopify + HubSpot + Outreach + Gong + Lindorff + Apollo dekker de samme bruksområdene — men er 7 leverandører, 7 fakturaer, 7 datasilo-er, ingen Identity Graph, ingen felles tone, ingen compliance-by-design på tvers, og samlet pris i USD som er 3-5x konsern-pris i NOK.

§4–§6 fortsetter — men nå med "konsumér LeadEasy-motoren" som default i stedet for "bygg fra null".

---

## 4. MatrixCore Engage — kundeengasjement (DYPT)

### 4.1 Hvorfor *vi* har en sterkere posisjon enn Invoyo til å bygge dette

Invoyo har fakturadata. Vi har noe rikere: **handelsdata + atferdsdata + AI-genererte profiler**. Konkret datagrunnlag vi allerede sitter på:

| Dataressurs vi har i dag | Hva det er verdt for marketing/engasjement |
|---|---|
| Hver ordres livssyklus (cart → checkout → fulfillment → levert → retur → reorder) | Hele livssyklus-arket per kunde, *per front* |
| RFM/CLV-segmentering (Recency, Frequency, Monetary, Customer Lifetime Value) | Klassiske marketing-segmenter ut-av-boksen |
| `replenishmentPredictions` (Task #818): vi vet *når* en kunde er tom | Den eneste plattformen i Norden som proaktivt vet at en kunde er tom om 7 dager |
| Behavior engine (`server/services/behavior-engine/`) | Real-time fraud + intent-signaler (cart-abandonment, browse-uten-kjøp, multi-front-handel) |
| GeoIP, device, VPN, multi-touch-attribusjon | Vet hvilken kanal som faktisk drev hver konvertering |
| `consent_log` med per-front + per-kategori (transactional/marketing) samtykke | GDPR/markedsføringsloven-compliant by design — sjelden i SMB-stack |
| Voice-conversation-analyser (sentiment, personlighet, tone) | Hvis Connect kobles på: tone-matching per kunde |
| Brandbook v2 (tone-spektrum, kanal-kort, distinctive brand assets) | Hvert utgående budskap kan rendres on-brand uten copywriter |
| Visual Engine V2 + Bilde-AI 2.0 (per-section bilder, kritiker-score, dedupe) | Kampanje-bilder som er på-brand og *ikke* gjentar seg |
| Cross-front kunde-graf | Vi vet at kunde X handler på Ditt Produkt *og* en annen front — relevans for cross-sell innenfor økosystemet |

Dette er **ingen** annen nordisk SMB-plattform har samtidig. Shopify har handelsdata men ikke voice-analyser eller compliant-by-design-samtykke. HubSpot har journeys men ingen norsk handelsforståelse. Klaviyo har segmenter men ingen voice + ingen brandbook + ingen lojalitet/abonnement-integrasjon.

### 4.2 Konkret produkt: "MatrixCore Engage"

#### Produkt 4a: Unified Customer Inbox (basert på Twilio Conversations)
Hver merchant-front får én innboks per kunde som viser *hver eneste interaksjon* kronologisk:
- Sendte fakturaer / ordrebekreftelser / fraktlapper
- E-poster (sendt, åpnet, klikket — fra Resend + SendGrid)
- SMS (sendt, levert, svart — vi har dette i `sms_outbox` + `sms_log`)
- WhatsApp-meldinger (begge veier — *nytt*)
- Voice-samtaler (med transkripsjon — Connect leverer dette)
- Webshop-events (la i kurv, kjøpt, returnert, browse)
- Retur-saker, klager, samtykke-endringer
- AI-genererte signaler (smart-inbox-treff fra Task #1110)

**Konkurrenter**: Front, Intercom, Zendesk Sunshine, Gorgias. **Forskjellen vår**: handelsdata + abonnement-status + lojalitetspoeng + replenishment-prediksjon er førsteklasses-borgere i tråden, ikke metadata på siden.

**Implementering**: ny `conversations`-tabell som binder `customerId` × `frontId` × `twilioConversationSid`. `communication_log` mates inn som event-stream. Conversations webhook → vår event-bus → Inbox-UI live via WebSocket-serveren vi allerede har.

#### Produkt 4b: Journey Builder (utvidelse av eksisterende `automation_flows`)
**Vi har allerede en visuell flow-bygger som faktisk eksekverer** (Task #636 — `automation-flows-runner.ts` med BFS over edges, action-typer `send_email`/`send_sms`/`log`, kontekst-templating). Dette er fundamentet.

Utvidelser som trengs for å gjøre den til en kommersiell journey-builder:
- **Action-typer**: `send_whatsapp`, `send_voice_call` (via Connect), `wait_until` (replenishment-prediksjon-trigger), `branch_on_segment` (RFM-bucket), `update_loyalty`, `add_to_cart_link`, `escalate_to_agent`.
- **Trigger-typer**: `replenishment_due_in_X_days` (vi har data!), `cart_abandoned_with_intent` (vi har behavior-engine!), `nps_low_score`, `subscription_renewal_due`, `loyalty_milestone_reached`, `cross_front_first_purchase`.
- **Templates-marketplace**: 8-10 ferdige flows som dekker D2C-standard:
  1. Velkomst-serie (kjøp #1)
  2. Pre-purring (vennlig påminnelse via foretrukket kanal lært fra historikk)
  3. NPS-loop (7 dager etter levering)
  4. Replenishment ("tomt om 7 dager — fyll opp med ett klikk")
  5. Vinn-tilbake (90+ dager inaktiv)
  6. Retur-bestasing (proaktiv "alt OK?" etter retur)
  7. Abonnement-redningsforsøk (før kansellering aktiveres)
  8. Cross-front-introduksjon (kunde på front A → tilbud fra front B i samme økosystem)
  9. Lojalitetsnivå-feiring
  10. VIP-segmentering (top 10% LTV → eksklusiv tilgang)

#### Produkt 4c: Marketing Campaigns (SendGrid AI som motor)
Klassisk e-post-marketing — *men med ferdige segmenter fra MatrixCore-data*:
- "Beste betalere" (CLV top 10%, alltid betalt på tid, abonnement aktivt)
- "På randen" (RFM R-score faller, ingen ordre siste 60 d, har vært aktiv før)
- "Tomt-snart" (replenishment-prediksjon i bucket 0-7 d)
- "Nye kunder" (< 3 ordrer)
- "Cross-front-potensial" (handlet på én front i økosystemet, ingen aktivitet på de andre)
- "Tapt" (180+ dager inaktiv, ingen abonnement)
- "Abonnement-risiko" (cancel scheduled, ingen reaktivering)

**SendGrid AI-funksjoner vi får på toppen**: emnelinje-A/B-testing, send-time-optimering per kunde, subject line generation (kombinert med Brandbook tone), engagement-scoring.

Vi *erstatter ikke* Resend — Resend forblir transaksjonelt (raskt, billig, deterministisk). SendGrid lever side om side for marketing-volum og AI-funksjoner. Begge logges i samme `email_outbox`/`communication_log`.

#### Produkt 4d: WhatsApp som førsteklasses kanal (Tech Provider Program)
**Dette er det viktigste taktiske valget i hele utvidelsen — særlig for et multi-front-system som vårt.**

Twilios WhatsApp Tech Provider Program lar oss provisjonere WABA (WhatsApp Business Account) på vegne av merchants via embedded flow direkte i NerveShell. Vi blir BSP (Business Solution Provider).

**For nordisk D2C er dette enormt:**
- WhatsApp har høy bruk i SE/FI, voksende i NO (særlig <40)
- Hver ny front i økosystemet vårt skal kunne aktivere WhatsApp på minutter, ikke uker
- Meta godkjenner templates per use-case (utility / marketing / authentication) — vi pre-godkjenner et standard-bibliotek for D2C ("ordrebekreftelse", "fraktlapp klar", "tomt-snart", "vinn-tilbake-tilbud", "retur-statusoppdatering", "NPS-spørsmål")
- Onboarding av en ny merchant-front blir et reelt salgsargument: "WhatsApp Business konfigurert ferdig, samme dag du går live"

**Konkurrenter** (Klaviyo, HubSpot, Shopify) lar deg koble *din egen* WABA — du må selv onboarde mot Meta i 2-3 uker. Vi gjør det embedded.

**Modell**: vi tar marginen mellom Meta-template-cost og det vi tar fra merchant. WhatsApp-meldinger er prises per *conversation* (ikke per melding) hos Meta — en samtale på 24t er én pris. Det er en gunstig pris-modell for vår use-case (mange kortvarige tx-meldinger samles i én samtale).

#### Produkt 4e: Compliant-by-design segment-engine
Dette er Engage's *moat* mot HubSpot/Klaviyo. Fordi vi sitter på `consent_log` per front × per kategori, kan vi automatisk:
- Ekskludere kunder uten marketing-samtykke fra alle marketing-flows
- Ekskludere kunder i aktiv inkasso/retur-tvist fra vinn-tilbake-kampanjer (bevarer relasjon)
- Ekskludere kunder som har sagt "STOP" på SMS (Task #634 — `Stop sending SMS to customers who replied STOP`) — vi har allerede STOP-håndtering!
- Respektere "stille perioder" per land (norsk markedsføringslov: ikke ringe etter 21:00, ikke SMS-marketing før 09:00)
- Auto-ruting til foretrukket kanal lært fra åpnings-/svar-historikk

**Selger som**: *"Den eneste marketing-plattformen i Norden hvor compliance er default, ikke et plugin du må huske å skru på."*

### 4.3 Pricing-implikasjon for Engage

| Lag | Pris-modell | Margin |
|---|---|---|
| Plattform-tilgang (Inbox + Journey-builder) | Månedsabonnement, prises per front/seat | 80% |
| SMS / WhatsApp | Pass-through fra Twilio + 25-40% margin | 25-40% |
| E-post (Resend tx + SendGrid marketing) | Volum-tier (de første 1000 inkl.) | 50% |
| Voice-minutter (Connect) | Pass-through + margin | 30% |
| AI-credits (kreativ generering, Visual Engine, kritiker-AI) | Egen meter, månedsbudsjett, soft cap | 70% |
| Premium templates (jus-godkjente, designet, brandbook-tilpassede) | Engangs eller abonnement | 90% |
| WhatsApp BSP-onboarding | Engangs setup-fee per front | 100% (vi gjør jobben én gang per merchant) |

CPaaS-volum-rabatten fra Twilio (basert på partner-status og volum) går rett i marginen vår. Dette er hvorfor SaaS-er bygd på Twilio kan ha sunne enhetsøkonomi-modeller — Twilio leverer infrastrukturen, vi tar applikasjonslaget *og* dataen *og* on-brand-genereringen.

---

## 5. MatrixCore Connect — AI + menneske-kundeservice (DYPT)

### 5.1 Status i dag — hva vi *allerede* har

Vi har bygget mer av Connect enn vi pleier å innrømme:

- **Orb-assistenten**: GPT-4o, 18+ tools, voice via OpenAI Realtime API, memory, proaktive notifikasjoner. **Men: kun for admin-bruk i NerveShell.** Den er ikke åpnet mot sluttkunder.
- **`voice_knowledge_base`, `voice_tactics`, `voice_conversation_analyses`, `voice_prompt_suggestions`**: hele kunnskaps- og taktikk-laget for samtaler. I dag underutnyttet.
- **`tactic-selector`**: velger taktikk basert på kontekst.
- **pgvector-embeddings (Task #76 ferdig)**: vi har allerede vektor-DB-en som Spoke-mønsteret bygger på.
- **`conversation-analyzer.ts`**: post-call-analyse som kunne mate self-learning-loopen.
- **Brandbook v2** (11 seksjoner inkl. tone-spektrum + kanal-kort): den deterministiske tone-of-voice-kilden hver agent (AI eller menneske) skal bruke.
- **Kunde-Hub**: 360°-profil med 5 tabs som er ~70% av et agent-skrivebord.
- **WebSocket-server** for sanntidshendelser.

Vi har bygget byggeklossene i forskjellige kontekster (Orb for admin-copilot, voice-tactics for inkasso-mønster fra forrige iterasjon). **Connect er konsolideringen** — én Brain, mange forfront-flater.

### 5.2 Hva Spoke + Flex + Copilot peker mot

**Spoke**: en kunnskapsmotor som *lytter* på samtaler og bygger søkbar KB som lærer. Vi har de fleste delene; mangler den løpende feedback-loopen.

**Flex + Copilot**: når menneske må ta over, får agenten:
- Sanntids-transkripsjon (vi har Realtime API)
- Foreslåtte svar fra Brain (vi har KB + Brandbook + tactic-selector)
- Sentiment-warning (vi har conversation-analyzer)
- Auto wrap-up (vi har tools.ts-mønsteret for tool-calls)
- Neste-beste-aksjon (vi har RFM + CLV + replenishment-prediksjon)

### 5.3 Konkret produkt: "MatrixCore Connect"

#### Produkt 5a: Universal Voice Agent
Generaliser Orb-pattern (som vi vet fungerer i admin) til en *kunde-vendt* voice-agent med pre-trente skills per merchant-front. Skills som ferdigpakker:

- **Ordrestatus** ("Hvor er pakken min?") — har data, har Bring/PostNord-tracking
- **Returer** ("Jeg vil returnere") — har retur-flow med automatisk label-issue
- **Faktura/betaling-spørsmål** — har full ordre-historikk
- **Abonnement-endring** (pause, kansellering, frekvens, leveringsadresse) — har subscription-actions
- **Replenishment-bekreftelse** ("Vi tror du er tom om 5 dager — vil du fylle opp?") — har prediksjon-data
- **NPS-oppfølging** ("Hvordan var siste levering?")
- **Lojalitetspoeng-spørsmål**
- **Cross-front-tilbud** ("Du handler på X, vi har en søsterfront Y med ...")

Hver skill = en kontekst med tools (tool-calling-pattern allerede etablert i `tools.ts`).

#### Produkt 5b: Chat Agent (samme Brain, tekst-kanal)
Samme LLM, samme KB, samme tools — men via chat-widget på merchant-storefront eller via WhatsApp Business. Twilio Conversations binder kanalene så samme samtale kan skifte kanal midt i.

**Implementasjon**: ny `connect-agent`-service som tar `frontId` + `customerId` + `channel` + `inputMessage` og returnerer enten `{message}` eller `{escalate, reason}`. Front-end widget er en liten React-komponent som embeddes i hver storefront-template.

#### Produkt 5c: Agent Workspace (Flex-inspirert, vi bygger eget)
Kunde-Hub utvides til full agent-arbeidsflate. Konkret legges til:
- **Live-conversations-listen** (alle åpne tråder, sortert etter sentiment + ventetid)
- **Live-overføring** fra AI til menneske med full kontekst (pluss conversation-history fra Inbox)
- **Sanntids-coaching-panel** ("kunden hørtes frustrert ut, anbefalt svar: ..." — bruker conversation-analyzer + Brandbook)
- **Auto wrap-up-notater** (post-call summary fra conversation-analyzer mates inn i `communication_log` + `tasks`)
- **Knowledge-suggester** ("Var dette svaret nyttig? Lagre som ny KB-entry?")

**Vi bygger eget — ikke embed Flex.** Begrunnelse:
- Flex er priset for enterprise-kontaktsentre med 50+ agenter
- Vi har allerede 70% av UI-en i Kunde-Hub + partner-portal
- Differensieringen ligger i at agent-skrivebordet vet *alt*: ordre, abonnement, lojalitet, RFM, replenishment, brandbook-tone — Flex vet ingenting av dette
- Bygger vi egen, kan vi pakke det per merchant-front med deres branding

#### Produkt 5d: Self-learning Brain (Spoke-mønster)
Hver løste samtale (AI eller menneske) blir trening:
1. Conversation-analyzer kjører post-call (allerede bygget)
2. Hvis svaret var nytt eller bedre enn KB-eksisterende, foreslås det som ny KB-entry
3. Merchant kan akseptere/avslå (i Kunde-Hub eller i ny "Brain"-tab)
4. Akseptert KB-entry embeddes via pgvector og er tilgjengelig for fremtidige samtaler

**Dette er den faktiske moaten.** Etter 6-12 måneder har en merchant-front en kunnskapsbase som er så finstilt på *deres* kunder, *deres* produkter, *deres* tone (via Brandbook v2) at det ville koste flere månedsverk å gjenskape andre steder. Hard lock-in.

#### Produkt 5e: Outbound voice-kampanjer (D2C-spesifikk)
Det Invoyo droppet — vi *beholder* og pakker proaktivt. Bruksaker:
- **Replenishment-call** for VIP-kunder (top 10% LTV) — "Vi tror du er tom snart, kan vi sende automatisk?"
- **Vinn-tilbake-call** for tapte high-value-kunder (telefon fra "merket" har høy relativ verdi for D2C)
- **NPS-call** for nylig leverte ordrer (1-spørsmål-call, opt-in-styrt)
- **Subscription-redning** (før kansellering aktiveres, et menneske/AI ringer)

**Compliance er innebygd** (Norsk markedsføringslov, Reservasjonsregisteret-sjekk via konnektor, opt-in-styrt, samme `consent_log`-disiplin som SMS).

### 5.4 Pricing

| Lag | Pris-modell |
|---|---|
| Connect Lite | AI-chat + AI-voice, 500 samtaler/mnd inkl. |
| Connect Pro | + Agent Workspace, ubegrenset samtaler, voice-minutter pass-through + margin |
| Connect Enterprise | + Custom skills, dedikert KB-trening, Brandbook-tilpasset tone |

---

## 6. Tech Provider-strategi — i stor grad allerede løst via Markato

Konsernet har allerede **Markato som BSP** for WhatsApp Tech Provider Program (eid og operert under LeadEasy-paraplyen, men teknisk anvendelig på alle tre plattformer). Det betyr at den lange ledetiden i Meta-onboarding er bak oss.

Det vi får per i dag via Markato:
- **Embedded WhatsApp-onboarding** — kan provisjonere WABA for nye merchant-fronter (MatrixCore) og nye debitor-portaler (Invoyo) uten at hver kunde må snakke med Meta
- **Volum-pricing på CPaaS** — Twilio + WhatsApp regnes på *konsern*-volum, 30-50% margin-løft
- **Pre-godkjente templates** — LeadEasy har et bibliotek for B2B; vi bygger D2C-bibliotek for MatrixCore (utility/marketing for "ordrebekreftelse", "fraktlapp klar", "tomt-snart" etc.) og inkasso-bibliotek for Invoyo (utility for "påminnelse", "purring", "betalingsbekreftelse")

**Konkret handling som gjenstår:**
1. **Konsolider Twilio-konto** under konsern-paraplyen (Markato/holding) for at alle tre plattformer regnes som ett volum — raskest margin-effekt, lite teknisk arbeid
2. **Søk Twilio Build Partner Tier 2/Gold** når konsern-CPaaS-omsetning er konsolidert (vi vil ha bedre listing/co-marketing-rettigheter)
3. **Bygg D2C- og inkasso-template-bibliotek** under Markato BSP for godkjenning hos Meta — ledetid er én gang per template, ikke per merchant

---

## 7. Datastrategi — den sanne moaten

Det Twilio aldri kan ta fra oss er **handelsdataen, atferdsdataen og brand-konteksten**. CPaaS-leverandøren leverer rør, ikke innhold. Vår differensiering:

| Datapunkt vi har | Hva andre Twilio-bygde SaaS-er ikke har |
|---|---|
| Fullstendig handels-livssyklus inkl. retur, abonnement, lojalitet, replenishment | Generelle CRM-er har spredte deler; klassiske marketing-tools har ingen fulfillment-data |
| Hvilken kanal kunden faktisk responderer på (SMS-svar, e-post-åpning, voice-pickup) | Konkurrentene gjetter |
| Sentiment/personlighet fra voice-analyser | Unikt for Connect-utstyrte stacks |
| Cross-front-handel innenfor økosystemet (kunde X handler på 3 av 5 fronts) | Unik for vår multi-tenant-modell |
| Replenishment-prediksjon (hvilke produkter, når) | Ingen i Norden gjør dette på SMB-nivå |
| Compliance-status per kommunikasjon (samtykke per front × kategori, STOP-håndtering, lokal lov) | Sjelden i SMB-stack |
| Brandbook v2 + Visual Engine V2 (deterministisk tone + on-brand bilder) | Unikt — generelle marketing-tools krever menneskelig copywriter/designer |
| **Invoyo-data: betalingsadferd, kreditt-score, inkasso-status, B2B-rolle** (via Identity Graph) | **Helt unikt — eneste D2C-stack i Norden hvor handel og kreditt-data ligger i samme konsern** |

Med dette i ryggen kan Engage gjøre ting konkurrenter ikke kan:
- Ikke send marketing-SMS til en kunde som er i aktiv retur-tvist (compliance + relasjon)
- Send replenishment via kanalen kunden statistisk svarer raskest på
- Generer on-brand kampanje-bilde + on-brand subject line + on-brand SMS-tekst i én flow
- Hold tilbake aggressiv vinn-tilbake mot kunder som nettopp avbestilte abonnement (cooldown)
- Cross-front-introduksjon kun til kunder med høy tillit-score og samtykke

**Posisjonering**: *"Compliant, on-brand marketing automation for nordiske D2C-merker — bygd på faktisk handelsadferd, ikke gjetting."* Det finnes ingen direkte konkurrent.

---

## 8. Fasing og roadmap

### Fase 0 (nå — 4 uker): Forutsetninger
- Søk Twilio Build Partner-status (gratis)
- Start WhatsApp Tech Provider-søknad (lang ledetid)
- Skriv en kort RFC for "MatrixCore Brain"-konsolidering (Orb + voice_knowledge_base + Brandbook + pgvector → ett service-grensesnitt)
- Beslutt: Resend + SendGrid hybrid (anbefalt) eller full SendGrid-migrasjon
- Scope: identifiser alle steder vi i dag har "halv-Engage" (smart-inbox, replenishment, NPS-loop, abandoned cart) — dette skal samles under Engage-paraplyen

### Fase 1 (1-3 mnd): Engage MVP
- **Conversations API-integrasjon** → Inbox v0 (SMS + e-post + WhatsApp i én tråd)
- **Multi-kanal sender** bak ett API: utvid eksisterende dispatcher-pattern fra `sms/dispatcher.ts` til generisk `comms/dispatcher.ts` med `email`/`sms`/`whatsapp` channels
- **Utvid `automation_flows`** med 4 nye action-typer: `send_whatsapp`, `wait_until_replenishment`, `branch_on_segment`, `escalate_to_agent`
- **3 ferdige journey-templates**: Replenishment, Pre-purring (vennlig), Vinn-tilbake (lavt-aggressivt)
- **Compliant segment-engine v1**: respekter `consent_log` + STOP-status + reservasjons-disiplin
- **Pricing-pakke** for Engage som add-on

### Fase 2 (3-6 mnd): Engage v1 + Connect MVP
- **Full journey builder** med visuell editor (utvid xyflow-builderen vi har)
- **Marketing Campaigns** med SendGrid AI bak (subject A/B, send-time, deliverability)
- **WhatsApp Business via BSP** for første merchant-front (vi har Tech Provider-status fra Fase 0)
- **MatrixCore Brain v1**: konsolider Orb + voice_knowledge_base + Brandbook + pgvector til ett service-grensesnitt
- **Connect Chat Agent** på første merchant-storefront
- **Agent Workspace v1**: oppgrader Kunde-Hub med live-conversations-list og live-overføring
- **Self-learning KB-loop**: post-call analyzer → "lagre som KB?"-flow

### Fase 3 (6-12 mnd): Plattform-spill
- **Connect Voice Agent** for kundeservice (utenom Orb-internbruk)
- **Outbound voice-kampanjer** for VIP/vinn-tilbake (compliance-først)
- **WhatsApp Tech Provider live** → embedded WABA-onboarding for nye merchant-fronts
- **Marketplace for journey-templates** (intern + community-bidrag)
- **Cross-front intelligence**: identifiser cross-front-handelsmønstre, foreslå kampanjer
- **Connect Agent Workspace v2** med sanntids-coaching og auto wrap-up

### Fase 4 (12+ mnd): Geografi og vertikal
- Sverige/Finland-tilrettelegging (lokal pricing, lokal samtykke-disiplin, lokal voice-tone)
- Vertikalpakker: "MatrixCore for kosttilskudd" (vår egen referanse), "MatrixCore for skjønnhet", "MatrixCore for premium-mat", "MatrixCore for digital-tjenester med abonnement"
- Hver vertikal får egen ferdig journey-pakke + KB-starter + Brandbook-tone-templates
- Åpent API mot Brain for merchants som vil bygge egne klient-apper

---

## 9. Pricing-modell-forslag (per merchant-front)

| Pakke | Inkluderer | Pris (NOK/mnd, indikativ) |
|---|---|---|
| **Storefront Starter** | Multi-tenant front, checkout, ordrebehandling, 100 ordrer/mnd | 799 |
| **Storefront Pro** | + Abonnement, lojalitet, replenishment-prediksjon, retur-flow | 1990 |
| **Innhold Lite** | Article Hub, 5 artikler/mnd, basis SEO/AI Visibility | 990 |
| **Innhold Pro** | Ubegrenset artikler, Visual Engine V2, Brandbook v2, Bilde-AI 2.0 | 2990 |
| **Marked** | Kampanje-Hub, Annonse-DNA, partner-portal, Driftsoversikt | 1490 |
| **Engage Lite** (NY) | Inbox + 1 journey + 1000 SMS/e-post inkl. + compliant segment-engine | 990 |
| **Engage Pro** (NY) | Ubegrenset journeys + WhatsApp Business + marketing campaigns + alle segmenter | 2490 |
| **Connect Lite** (NY) | AI chat + AI voice, 500 samtaler/mnd | 1490 |
| **Connect Pro** (NY) | + Agent Workspace, ubegrenset samtaler, self-learning KB | 3490 |
| **Invoyo betalingsadapter** (NY, konsern-intern) | Faktura-checkout + EHF + automatisk pre-purring/purring/inkasso + B2B-checkout-modus + valgfritt fordrings-marketplace | 490 (eller inkludert i Bundle) |
| **Bundle (alt)** | Storefront Pro + Innhold Pro + Marked + Engage Pro + Connect Pro **+ Invoyo betalingsadapter** | **9990** (~30% rabatt vs sum, og merchant slipper å forholde seg til to vendorer for betaling) |
| **Konsern-Bundle** (NY) | MatrixCore Bundle + Invoyo betalings-adapter + LeadEasy Sales Suite (10 selger-seter) — for SMB-er med både D2C-merke og B2B-salg | **~24.990** (~35% rabatt vs sum, én faktura, én support, én Identity Graph) |

CPaaS-forbruk (SMS, voice, WhatsApp, e-post over inkludert) faktureres separat med 25-40% margin.

**LTV-effekt**: en merchant-front som starter på Storefront Pro (1990) og gradueres til Bundle (9990) over 12 måneder = 5x ARPU-løft. Det er hele poenget med utvidelsen.

**Per-front-pricing er nøkkelen**: en merchant med 3 fronter i økosystemet vårt (typisk for D2C-grupper med flere submerker) betaler 3x — men får cross-front-funksjonalitet (kunde-graf, cross-sell, delt brain) som ingen annen plattform kan gi.

---

## 10. Hva som må stemmes ut, ikke inn

For å være ekte skeptisk: ikke alt vi *kan* bygge bør vi bygge.

| Idé | Anbefaling |
|---|---|
| Embedde Twilio Studio direkte | **Nei.** Vi har egen `automation_flows`-bygger som *faktisk eksekverer* (Task #636). Kannibalisering, dobbeltvedlikehold. Bruk Studio kun som referanse for hvilke ferdige flows som er industri-standard. |
| Bygge Flex-erstatning fra null | **Nei.** Bygg på Kunde-Hub + partner-portal, oppgrader gradvis. Ikke blank slate. |
| Hopper rett på CDP-merkelapp i markedsføringen | **Forsiktig.** CDP er hot men overhypet, særlig i SMB-Norden. Selg det som "Kunde-360" eller "smart kundeprofil" — kjente begreper. |
| Egen e-post-infra | **Nei.** Resend + SendGrid hybrid. Vi vil ikke bygge deliverability-team. |
| Voice-AI for alle bruksaker dag 1 | **Forsiktig.** Inkasso fungerte for Invoyo fordi det er regulert og forutsigbart. For D2C er ordrestatus / retur / abonnement de enkle skillsene. Start med 5-7 godt definerte, ikke 50 vage. |
| Bygge egen pgvector-RAG-motor som generelt produkt | **Nei.** pgvector er internt verktøy. Hold det smalt — Brain er for *våre* merchants, ikke et generelt LLM-RAG-produkt vi selger til andre. |
| Migrere all transaksjonell e-post fra Resend til SendGrid | **Nei.** Resend er raskt og billig for tx. SendGrid for marketing. Hybrid. |
| Bygge egen storefront-SDK fra null til konkurrere med Shopify Hydrogen | **Vi har den allerede** (`packages/storefront-sdk`). Hold den fokusert på MatrixCore-fronts, ikke prøv å bli en generell headless-SDK. |
| Multi-tenant kunnskaps-base hvor merchants ser hverandres KB | **Nei.** Per-front Brain-isolasjon er essensielt for tillit. Cross-front-læring kan skje på *anonymisert* mønster-nivå (f.eks. "denne typen kampanje konverterer 12% bedre"), ikke på rå-data. |

---

## 11. Konkurransebilde i Norden

| Konkurrent | Hva de gjør | Hva de mangler vs MatrixCore Storefront+Engage+Connect |
|---|---|---|
| **Shopify** (+ Klaviyo + Gorgias) | Komplett D2C-stack | Ikke nordisk-tunet (Vipps, Klarna v3, norsk samtykke-disiplin halvgjort), 3+ separate verktøy, ingen voice-AI, ingen brandbook-as-code |
| **Klaviyo** | E-post + SMS marketing | Ingen handels-plattform, ingen voice, ingen WhatsApp-BSP for nordiske SMB, ingen compliance-by-design |
| **Centra / Brink** | Nordiske headless-commerce | Ingen marketing/engasjement-lag, ingen voice/AI-agent, ingen Brandbook |
| **HubSpot** | CRM + marketing | Ingen norsk handels-integrasjon, generelt og dyrt, ingen voice-AI for kundeservice |
| **Intercom / Front / Gorgias** | Customer messaging | Ingen handelsdata førsteklasses, ingen voice, ingen lokal compliance |
| **Voyado** (SE) | Loyalty + marketing for retail | Ingen e-commerce-plattform under, ingen AI-content, ingen voice |
| **Mailchimp** | E-post marketing | Ingen handels-data, ingen voice, ingen WhatsApp BSP |
| **Spond / Marketo / Adobe** | Enterprise marketing | For tungt og dyrt for D2C-SMB |

**Den unike kombinasjonen konsernet (MatrixCore + Invoyo + LeadEasy + Markato BSP + Ditt Selskap + Virena + Nordic Refined) har**: nordisk handels-stack (Vipps/Klarna/Bring/PostNord innebygd) + **innebygd faktura/EHF/inkasso via konsern-eide Invoyo** + multi-front kunde-graf + **3-veis Identity Graph (B2C handel ↔ B2B kreditt ↔ B2B salgs-pipeline)** + AI-content-pipeline + Brandbook-as-code + voice/chat-agent med felles `@konsern/brain` (forsterket av Invoyos inkasso-tactics og LeadEasys Conversation Intelligence) + compliance-by-design + replenishment-intelligence + **WhatsApp BSP allerede operativ (Markato)** + **Conversation Intelligence på NO/SE/DK/EN i produksjon (LeadEasy)** + **MatrixCore produksjonsbevist på 7+ konsern-fronter, 3 kategorier, 2 markeder før vi har solgt til én ekstern merchant**. **Ingen konkurrent har mer enn 3 av 12. Og ingen kan kopiere konsern-koblingen uten å kjøpe opp tre plattformselskaper og en merkevareportefølje. Det er forretningsplanen.**

---

## 12. Arbeidsdeling MatrixCore ↔ Invoyo i konsernet

Konsernet har to produkter med to målgrupper og to merkenavn — men én delt infrastruktur. Det er ikke en motsetning, det er en arbeidsdeling. Invoyo (frittstående) droppet outbound markedsføring og kundeservice-agenter fordi *Invoyo-merket* er transaksjonelt B2B og ikke skal sende "morsomme nyhetsbrev" til en faktura-mottaker. MatrixCore *beholder* dem fordi *MatrixCore-merket* selger D2C-merkevarer hvor outbound er hjerteslaget.

| Område | Invoyo (frittstående) | MatrixCore | Konsern-effekt |
|---|---|---|---|
| Outbound marketing-kampanjer | Droppet (feil tone for faktura-merket) | **Kjerne** | Marketing-templates utvikles én gang i MatrixCore, Invoyo bruker dem ikke |
| Kundeservice-agent-skrivebord | Droppet for Invoyo-merket | **Kjerne** | Bygges i MatrixCore Connect, men **voice-tactics fra Invoyos inkasso-samtaler trener Brain** |
| Outreach bygd på kundedata | Droppet for Invoyo-merket | **Kjerne** | RFM/CLV fra MatrixCore + kreditt-score fra Invoyo = bedre segmenter enn noen kan matche |
| Voice-agent | Inkasso-spesifikk (deres styrke) | Generell kundeservice + outbound replenishment/vinn-tilbake | **Felles Brain — Invoyos vanskelige-samtale-skills overføres til MatrixCore Connect** |
| WhatsApp BSP-status | Sterk i deres roadmap | Sterk i vår roadmap | **Én Tech Provider-status i konsernet — begge bruker den** |
| CPaaS-konto (Twilio, SendGrid) | Egen kontrakt | Egen kontrakt | **Bør konsolideres til konsern-konto** for volum-rabatt (30-50% margin-effekt) |
| Inkasso | **Kjerne** | Ikke i MatrixCore-merket — men **levert via Invoyo-adapter i checkout** | Konsern leverer hele kjeden uten å lage én monolitt |
| EHF / B2B-faktura | **Kjerne** | Ikke i MatrixCore-merket — men **levert via Invoyo-adapter i checkout** | Samme — D2C-merchants får B2B-funksjonalitet ved å skru på Invoyo-adapter |
| Identity Graph | Bidrar med betalings-/kreditt-data | Bidrar med handels-/atferdsdata | **Konsern-lag — ingen av plattformene eier det alene** |
| Knowledge Brain | Inkasso-skills, vanskelige samtaler | D2C-skills, kundeservice, marketing | **Felles `@matrix/brain`-grensesnitt med per-tenant-isolasjon, mønster-nivå deling** |

**Praktisk**: når Invoyo (frittstående) sier "vi bygger ikke marketing-templates", betyr det i konsern-sammenheng at *konsernet bygger dem én gang i MatrixCore*, og at Invoyo-merket holder seg til transaksjonelt B2B fordi det er der deres merkenavn har troverdighet. Konsern-fordelen er at vi får begge tonene riktig uten å smelte merkene sammen.

---

## 13. Konklusjon — den utvidede planen i én setning

> MatrixCore går fra å være "Ditt Produkts interne admin + en partner-portal" til å bli **"operativ-OS for nordiske D2C-merker — med konsern-eide Invoyo som innebygd betalings-, faktura- og B2B-motor"**: vi vet hvem hver kunde er på tvers av hele økosystemet (D2C *og* B2B via Identity Graph), hvilke produkter de trenger neste uke, hvilken kanal de svarer på, hvilken kreditt-status de har, og vi snakker med dem on-brand på alle kanaler — fra første visning til siste reorder, fra B2C-impulskjøp til EHF-faktura — bygd på delt Twilio-stack under panseret og delt Brain over. **Konsern-koblingen er moaten konkurrenter ikke kan replikere uten å kjøpe opp to selskaper.**

**Seks konkrete neste steg, i rekkefølge:**
1. **Konsolider Twilio + SendGrid + Anthropic + OpenAI til konsern-kontoer** under holding/Markato (raskest margin-løft, lite teknisk risiko, 30-50% bedre CPaaS-pricing — gjelder alle tre plattformer)
2. **Pakk LeadEasys multi-kanal-motor og Conversation Intelligence som `@konsern/comms` + `@konsern/brain`** — to delte biblioteker som MatrixCore og Invoyo plugger inn i. Dette er hovedinvesteringen, og største kilde til hastighet.
3. **Bygg 3-veis Identity Graph v0** — match MatrixCore `customers` ↔ Invoyo `debtors` ↔ LeadEasy `leads/accounts/contacts` via telefon/epost/org.nr. Dette låser opp alle cross-domain-segmentene, kontekst-kortene og cross-sell-flows.
4. **Bygg MatrixCore Engage som adapter på `@konsern/comms`** — Inbox + 3 ferdige journeys (Replenishment, Pre-purring, Vinn-tilbake) + WhatsApp via Markato BSP. Estimat: 4-6 uker (var 8-12 — kuttet i halv via LeadEasy-gjenbruk).
5. **Bygg MatrixCore Connect som adapter på `@konsern/brain`** — Agent Workspace + voice/chat-agent med Brandbook-tone. Estimat: 4-6 uker.
6. **Bygg Invoyo betalings-adapter i MatrixCore-checkout** — faktura/EHF/inkasso/B2B-checkout-modus. Estimat: 2-3 uker (kjent PSP-adapter-pattern).

**Total estimat for hele utvidelsen: 12-16 uker for et lite konsern-team**, ned fra 30+ uker hvis hver plattform hadde bygget for seg selv.

**Rollout-rekkefølge for hver ny funksjon (gjelder alle steg over):**
1. Ditt Produkt (kjent kundebase, lavest risiko)
2. Resten av Ditt Selskap-paraplyen (Alpha Man, Nova Dea, Royal Burner, OptiSleep — validerer paraply-modell)
3. Virena NO (kategori-bytte: skincare-spesifikke krav)
4. Virena SE (multi-marked-validering)
5. Nordic Refined (high-value/low-frequency-modell)
6. Først *deretter* selges funksjonen som tilgjengelig til eksterne MatrixCore-merchants

Konsern-merkene er **vår egen beta-bench**. Hver funksjon får 6 reelle produksjons-fronter å bevises på før første eksterne salg.

---

## Vedlegg A — Hvor i kodebasen Engage/Connect bygger på det vi allerede har

| Ny funksjon | Eksisterende byggekloss | Filer |
|---|---|---|
| Multi-kanal dispatcher | SMS-dispatcher med outbox + idempotens | `server/services/sms/dispatcher.ts`, `server/sms.ts` |
| Conversations Inbox | `communication_log`, WebSocket-server | `server/services/notification-service.ts`, `server/index.ts` |
| Journey-templates marketplace | `automation_flows` + runner | `server/scheduler/automation-flows-runner.ts` |
| Compliant segment-engine | `consent_log` med per-front × kategori | `shared/schema/system.ts`, eksisterende STOP-håndtering (Task #634) |
| Replenishment-trigger i journeys | `replenishmentPredictions` | `server/services/replenishment-service.ts` |
| Brain (KB + tone + tactics) | `voice_knowledge_base`, Brandbook v2, pgvector, Brandbook-AI | `server/services/voice-agent/`, `client/src/pages/admin/_shell/Brandbook.tsx` |
| Agent Workspace | Kunde-Hub | `client/src/pages/admin/_shell/MedlemDetaljDrawer.tsx`, Kunde-Hub-tabs |
| Conversation-analyzer | Eksisterer for inkasso-mønster | `server/services/voice-agent/conversation-analyzer.ts` |
| Marketing campaigns | Kampanje-Hub | `server/routes/campaign-hub.ts`, `KampanjeHub.tsx` |
| Cross-front-segmenter | Cross-front kunde-graf (ingen `frontId` på `customers`) | `docs/architecture/08-fraud-cross-front.md` |
| **Invoyo betalings-adapter i checkout** | **Eksisterende PSP-adapter-pattern (Vipps/Klarna/Stripe)** | `server/services/payments/` (ny `invoyo-adapter.ts`) |
| **Identity Graph (cross-domain B2C↔B2B)** | **Cross-front kunde-graf + Invoyos debtors-tabell** | Ny `identity_graph_*` i konsern-DB eller dedikert service |
| **Konsern-CPaaS-konto** | Eksisterende Twilio/SendGrid-integrasjoner | Operativt — kontrakt-konsolidering, ikke kode-arbeid |
| **Brain delt med Invoyo** | `voice_knowledge_base`, `voice_tactics`, pgvector + Invoyos inkasso-tactics | Nytt service-grensesnitt `@matrix/brain` |
| **Compliance-regler trent på Invoyo-data** | Eksisterende `consent_log` + Invoyos inkasso-status | Ny regel-evaluator i Engage segment-engine |
| **`@konsern/comms` (multi-kanal dispatcher + Conversations API + compliance + budget)** | **LeadEasy har det allerede i produksjon (Tasks #817–#821)** | Refaktor til delt bibliotek; MatrixCore + Invoyo plugger inn |
| **`@konsern/brain` (KB + tactics + Brandbook + Conversation Intelligence + pgvector)** | **LeadEasy Conversation Intelligence + MatrixCore voice_knowledge_base/Brandbook v2/pgvector + Invoyo inkasso-tactics** | Slå sammen til ett service-grensesnitt med per-tenant isolasjon |
| **3-veis Identity Graph** | Cross-front kunde-graf + Invoyo debtors + LeadEasy leads/accounts | Ny `identity_graph_*` i konsern-DB |
| **Markato BSP** | **Allerede operativ for LeadEasy** | Konfigurer for MatrixCore-merchants (D2C-templates) og Invoyo (inkasso-templates) |
| **Selger-Copilot → Kundeservice-Copilot** | LeadEasy Selger-Copilot drawer (3 faner: Pre/Live/Wrap-up) | Same drawer-pattern, andre skills, leser fra `@konsern/brain` |
| **LeadEasy renewal-radar → MatrixCore abonnement-redningsforsøk** | LeadEasy 120/90/60/30-dagers checkpoints med automatisert handling | Mapping `subscription_renewal_due` → checkpoint-modell |
| **LeadEasy signal-respons → MatrixCore cart-abandonment-respons** | LeadEasy "kontakt på åpen deal besøker pris-side → SMS innen 60s" | Mapping `BehaviorEvent` → samme trigger-pattern |

**Gjenbruks-rate er høy.** Det er nettopp derfor MatrixCore kan bygge Engage+Connect raskere enn en greenfield-konkurrent — de fleste rørene ligger der allerede, vi pakker dem som kommersielle linjer.
