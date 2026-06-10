# Dyp analyse: FastSpring vs MatrixCORE — abonnement og betaling

Kilder: `fastspring.com/subscription-management`, `developer.fastspring.com` (hentet via `llms.txt`-indeks og 36 .md-sider lastet ned til `.local/analyse-fastspring/docs/`). Kodebase kartlagt via `server/services/subscription-*`, `server/services/payments/`, `server/services/tax/`, `server/services/billing/`, `shared/schema/membership.ts`.

---

## 1. Hva FastSpring egentlig er

FastSpring er ikke en betalingsgateway — de er en **Merchant of Record (MoR)**. Det betyr at FastSpring juridisk sett er selger av produktet ditt mot sluttkunden. Konsekvenser:

- FastSpring fakturerer sluttkunde, krever inn MVA/sales-tax i over 200 land/regioner, og innberetter selv til skattemyndighetene.
- FastSpring har all PCI DSS-, GDPR- og chargeback-eksponering.
- Du får utbetaling 1–4 ganger i måneden (2x default: 15. og månedsslutt) etter at FastSpring har trukket sin prosent + transaksjonsgebyr.
- Du eier produktet og kunde-relasjonen, men ikke transaksjonen.

Dette er fundamentalt forskjellig fra MatrixCORE: vi er en plattform der **kunden selv er merchant** (Hefner Holdings, Ditt Produkt, Ditt Selskap osv.) og snakker direkte med Stripe/Vipps/Klarna. Vi tar ingen MoR-risiko.

Dette skillet er viktig fordi det betyr noen FastSpring-funksjoner ikke er relevante for oss å kopiere (deres skatte-engine, payout-portal, fraud-engine på MoR-nivå), men funksjons-mønstrene rundt abonnement, dunning, selvbetjening og analytics er svært etterligningsbare.

---

## 2. FastSpring funksjons-katalog (kjernemodulene)

### 2.1 Abonnement-typer
| Type | Hvordan | Vår status |
|---|---|---|
| **Automatic** | Kortet lagres ved første salg, FastSpring trekker automatisk hver periode | ✅ Vi har dette via Stripe-adapter |
| **Manual renewal** | Kunde må aktivt betale hver fornyelse (faktura/lenke) | ⚠️ Delvis — vi støtter faktura, men ikke som "manual renewal subscription"-konsept med toggle |
| **Managed (charge on demand)** | Kortet lagres, men selger trigger hver charge via API/UI når de selv vil | ❌ Mangler |
| **Auto-renew into different subscription** | Trial kan auto-renew inn i en helt annen plan ved utløp | ❌ Mangler |
| **Co-term groups** | Flere abonnement på samme konto justeres til felles fornyelses-dato med proration | ❌ Mangler |

### 2.2 Trial-management
FastSpring har tre eksplisitte trial-modi:
1. **Free uten betaling** — bare navn + e-post, kunde må aktivt konvertere ("Pay now"/"Pay later")
2. **Free med betaling** — kort lagres ved sign-up, charges automatisk når trial utløper
3. **Paid trial** — redusert pris i X perioder, deretter full pris

Pluss:
- **Reactivation-vindu** (default 30 dager, opp til 90) — utløpt trial kan reaktiveres via API uten ny sign-up. Egen `POST /subscriptions/{id}/convert`-endpoint.
- **Prevent trial hopping** — script-mønster mot `subscription.activated` webhook som ser etter samme account på flere trials og auto-kanseller.
- **Trial reminder** webhook + e-post X dager før konvertering.

**Vår status**: Vi har trial-felt på medlemskap, men ikke de tre modusene som førsteklasses konsept, ikke reactivation-vinduet, og ikke trial-hopping-vern (vi har generisk fraud).

### 2.3 Plan-endringer / proration
- **Preview proration API** (`POST /subscriptions/estimate` med `preview: true, prorate: true`) — returnerer eksakt charge/credit før commit.
- **Change & Prorate Now** vs **Change at next renewal** vs **Change without proration** — tre eksplisitte modi i UI.
- Renewal-invoice-flow med 3 use cases: ingen endring / endring ved neste fornyelse / endring umiddelbart med proration-PDF.

**Vår status**: `computeProration` i `subscription-pricing.ts` regner pro-rata på kalenderdager, og `swapPlan` finnes. Vi mangler imidlertid preview-endpoint og en "tre-modus"-UI for endringer.

### 2.4 Pause
- Selger eller kunde kan pause for 1–10 fornyelses-sykler.
- Eget `POST /subscriptions/{id}/pause` + `/resume`-API.
- `subscription.paused` / `subscription.resumed` webhooks.
- Konfigurerbart per plan om kunde får pause selv (alternativ til kansellering).
- Schedulert pause kan avbrytes før den trer i kraft.

**Vår status**: Status `past_due` finnes i `MEMBERSHIP_STATUSES`, men ingen `paused`-state med automatisk resume-dato. Mangler både API og selvbetjening.

### 2.5 Cancellation-survey
Innebygd kanselleringsundersøkelse med 6 predefinerte grunner (Cost, Need, Usability, Support, Integration, Alternative) + obligatorisk "Other". Sellere velger hvilke som vises. Kunder svarer på AMP. `GET /cancelSurvey/responses` for å hente svar.

**Vår status**: ❌ Mangler helt. Vi har `enqueueWinbackFlow` (3-stegs e-post 7/21/45d), men ingen feedback-loop.

### 2.6 Dunning (failed payment recovery)
- **Account Updater**: 5 dager før hver rebill, FastSpring spør kortnettverket om kortet har fått ny utløpsdato/nummer.
- **Automatic retries**: dag 1, 3, og 5 etter decline. Hver retry trigger e-post-varsling.
- **Soft decline vs Restricted decline**: soft prøves på nytt via separat prosessor-rute; restricted blokkeres permanent.
- **Customer-facing error messages** er standardisert.
- 4 konfigurerbare notification-knotter per plan: Trial Reminder, Payment Reminder (1 uke før), Overdue Notification (hver uke i 4 uker etter feil), Cancellation Reminder.

**Vår status**: `subscription-dunning.ts` finnes, men mangler:
- Account-updater (Stripe har dette innebygd — vi må bare aktivere det)
- Eksplisitt retry-schedule (1/3/5d) som kan justeres per tenant
- Soft vs hard decline-klassifisering (vi sjekker ikke `decline_code` mot Stripe sin liste)
- Notification-matrix per plan (vi har global config)

### 2.7 Coupons / rabatter
- Percent off / Amount off, valuta-spesifikke beløp
- Multi-discount coupons (samme coupon = forskjellige rabatter)
- Bruksgrense per kode, dato-vindu, produkt-filter
- **Discount Duration** i antall billing-perioder
- **Combine Discounts** flagg for stacking
- Coupon kan brukes på recurring charges, ikke bare første

**Vår status**: Vi har `promotion-stack-policy.ts` med "Promotion-paraply" og prioritering. Sammenlignbart eller bedre på stacking-policy. Vi mangler imidlertid:
- Eksplisitt "limited duration"-knap (X billing-perioder, så fall til full pris)
- Multi-discount coupon (samme kode = forskjellige rabatter per produkt)
- Coupon-bruksgrense per kode med automatisk disabling

### 2.8 Renewal invoicing (manuell fakturering av abonnement)
3 use cases i UI:
1. **Ingen endring** — generer PDF, send e-post med "Pay Now"-lenke, kunde betaler i modal
2. **Endring ved neste fornyelse** — rediger plan først, så generer
3. **Endring umiddelbart** — preview proration, så generer med justert beløp

PDF har "PO Number"-felt. Etter betaling oppdateres rebill-dato automatisk.

**Vår status**: Vi har faktura-tjenester (`invoice-service.ts`, `pdf.ts`, sekvens-nummer, KID), men har ikke et "Generate Renewal Invoice"-flow knyttet til subscription-management-UI.

### 2.9 B2B / Invoice-based purchases (PO)
- Kunde velger "faktura" som betalingsmetode på checkout
- To flows: **Automatic** (lever umiddelbart, betal innen X dager) eller **Manual** (krever selger-godkjenning)
- Default 45d due + 30d grace = 75d før auto-cancel
- Sjekk-betaling støttet for US
- Egne webhooks: `order.approval.pending`, `order.payment.pending`

**Vår status**: ✅ Vi har B2B kreditt-sjekk (`b2b-credit.md`), faktura-betaling, NS 4102. Sannsynligvis sterkere enn FastSpring på norsk B2B (KID, OCR, Bokføringsloven). Mangler:
- Eksplisitt "Manual approval"-modus på checkout
- 75-dagers cancel-grace med auto-prosess

### 2.10 Interactive Quotes (IQ)
Egen modul: send price-quote via lenke, kunden ser pricing-komponenter (volum, add-ons), kan akseptere og konvertere til ordre selv. Egen `quote.created` / `quote.updated`-webhooks. Tags, templates, discount-konfig per quote.

**Vår status**: ❌ Mangler. Vi har B2B-prislister, men ikke en quote-builder med kunde-akseptert konvertering.

### 2.11 Embedded Payment Management (EPML)
Et eget JS-bibliotek der kunder kan oppdatere/legge til/slette betalingsmetoder **direkte på sellers nettside**, ikke via redirect til portal. Selger genererer en `authenticatedURL` server-side per kunde og initierer komponenten med kun et subscription-ID.

```js
fastspring.epml.init({authenticatedURL});
fastspring.epml.paymentManagementComponent('subscription-id-123', 'en');
```

**Vår status**: ❌ Vi har ingen embed-bar payment-management-komponent. Kundeportal under `/min-side` er separat side, ikke embed på en hvilken som helst storefront.

### 2.12 Account Management Portal (AMP)
Hosted self-service der kunder ser ordrer, abonnement, fakturaer, kan endre betalingsmetode, kansellere, pause, switche manual↔auto-renewal, generere proforma-faktura, og laste ned alt.

**Vår status**: Vi har `/min-side` i `client/src/pages/`, men explore-subagent flagget det som "uferdig". FastSpring sin AMP er mer komplett.

### 2.13 Notification-matrise per plan
Per abonnement-plan kan selger toggle og redigere mal for:
- Trial Reminder
- Payment Reminder (X dager før scheduled charge)
- Overdue Notification (hver uke i 4 uker etter feil)
- Cancellation Reminder

Disse er knyttet direkte til webhooks (`subscription.trial.reminder`, `subscription.payment.reminder`, `subscription.payment.overdue`).

**Vår status**: Vi har Resend/Twilio og flow-bygger, men ikke per-plan notification-matrise med disse fire ferdige knottene.

### 2.14 Webhooks-arkitektur
- 27+ event-typer
- HMAC SHA256-signering, oppdaterbar uten downtime via `update-a-webhook-key-secret`
- **Webhook Expansion**: utvidet payload med relaterte objekter inline
- **Webhook Log** med status (Not attempted / Failed but will be retried / Success / Permanently failed), antall forsøk, JSON-payload, manual resend
- **`/events/unprocessed`-API** for å hente missed events ved nedetid
- "Processed" vs "Unprocessed" markering med eget endpoint
- Påminnelse: webhooks kan batches og forsinkes ved scheduled rebill-bølger

**Vår status**: Vi har `webhook-idempotency.ts` og PSP-spesifikke webhook-handlers. Mangler:
- Sentralt "webhook log"-UI med manual resend
- `/events/unprocessed`-mønster (vi har dependency på at PSP eier replay)
- Webhook expansion / inline-objekt-ekspansjon

### 2.15 Payment hierarchy
Smart pre-select av betalingsmetode basert på:
1. Device (Apple → Apple Pay øverst)
2. Geografi/IP (NL → iDEAL, BR → Pix)
3. MRU (most recently used) for returning customers — kommer snart

**Vår status**: Vi viser metoder etter en `payment-policy.ts`-resolver, men ingen device-detection eller region-baserte default-shifts.

### 2.16 Machine-learning fraud
FastSpring kjører en ML-engine på MoR-nivå (de har tilgang til cross-merchant signal). Mark orders med "Risk Analysis"-tag.

**Vår status**: Vi har et sterkere fraud-stack på vårt nivå: `runFraudCheck`, identitet-graf, cross-front fraud (docs `08-fraud-cross-front.md`, `13-behavioral-fraud-and-pattern-engine.md`). Vi har ikke trent ML-modell, men har regelmotor + behavioral patterns. Dette er trolig ett område der **vi er bedre enn FastSpring** for vår use case.

### 2.17 Chargeback-håndtering
- MoR fjerner penger fra payout umiddelbart ved dispute
- Bank-prosess 60–75 dager
- Selger sender bevis via FastSpring-UI
- Kort blokkeres 90d etter chargeback
- PayPal: 48-timers respons-vindu før FastSpring refunderer

**Vår status**: Som ikke-MoR har vi ikke dette ansvaret — Stripe/Klarna håndterer det. Vi bør likevel ha en intern "dispute-inbox" som speiler PSP-webhooks.

### 2.18 Pricing-modi
- **Gross Pricing**: pris vist inkluderer skatt → din margin varierer per land
- **Net Pricing**: pris er eks skatt → kunde ser variabelt total, din margin er fast
- USD-orders behandles alltid som Net
- India RBI: alle indiske kort må bruke manual renewal (regulatorisk)
- Pix Automatico: max 1 charge per 7d
- UPI: > 15.000 INR går automatisk i dunning

**Vår status**: Vi har MVA-engine (`tax/`) med NO/EU/UK/US, men ikke en bevisst gross/net-toggle per Front. Mangler regulatoriske spesialregler for India/Brasil.

### 2.19 Split partner accounts (affiliate/revenue-share)
Konfigurerbar splitt på Sale Price eller Revenue (med eller uten å dele FastSpring-fee), per store/produkt/source-tag. FastSpring trekker partneren sin del fra payout og betaler dem direkte.

**Vår status**: ❌ Mangler. Vi har ads-partner-portal nevnt i `replit.md`, men ikke en automatisk revenue-share-motor for partnere/affiliates.

### 2.20 Dashboards (subscription, trials, recognition)
- **Subscription dashboard**: MRR med fire kategorier (Existing/Activation/Expansion/Contraction), MRR Growth Rate, MRR Trend, ARR, Active Customers, Subscriber Loss, MRR Churn Rate, Average MRR/Customer, LTV, drill-down + CSV-export per produkt/land/coupon
- **Trials dashboard**: signups by type, top 10 produkter, by country (kart), lifecycle stacked bar (Converted/Ended/Canceled/Active), sunburst conversion rate by trial type × plan term
- **Recognition dashboard**: revenue recognition (accrual) for regnskap

**Vår status**: `profit-engine.ts` er sterk på per-produkt margin og lønnsomhet, men vi mangler:
- MRR-graf med Existing/Activation/Expansion/Contraction-buckets
- Standardisert LTV-formel (Average MRR / Churn) på et lett-tilgjengelig sted
- Trial-dashbord
- Revenue Recognition / accrual-dashbord (selv om Tripletex har det)

### 2.21 Betalingsmetode-bredde
Eksplisitte adaptere: Credit Card (alle store nettverk), PayPal, Apple Pay, Google Pay, Amazon Pay, ACH Direct Debit (US), SEPA, Klarna Pay Now, iDEAL, Bancontact, Pix, Pix Automatico, UPI, Kakao Pay (KR), Mercado Pago (BR/MX/CL), Brazilian Card (Elo/Hipercard).

**Vår status**: Stripe + Vipps + Klarna. Stripe gir tilgang til mange av disse "gratis", men vi har ikke første-klasse adaptere med riktig UX per metode. Vipps gir oss noe FastSpring **ikke** har (vi er bedre i Norge).

---

## 3. Sammenligning: hvor står vi?

### 3.1 Områder der vi allerede er likeverdige eller bedre
| Område | Hvorfor vi er sterkere |
|---|---|
| Norsk B2B & regnskap | KID, NS 4102, Bokføringsloven 10-år, Tripletex-integrasjon, OCR-bunter |
| Norske betalingsmetoder | Vipps (recurring + engangs), Klarna |
| Multi-tenant | Tenant → Org → Brand → Front; FastSpring er én merchant per konto |
| Fysiske varer | PostNord/Bring 3PL, multi-warehouse, retur-håndtering |
| AI-first content | Claude + GPT-4o for content, ads, Orb support, brandbook |
| Identitet-graf & CDP | Cross-front identity, behavioral pattern engine, segmenter, predictions |
| Lønnsomhets-motor | Per-produkt margin, kostpris, profit-engine 4 faser |
| Storefront-decoupling | Headless Vite-storefront, ikke bare FastSpring-hosted checkout |
| Visuelle Orb-events | Cross-tab event-bus for UI-reaksjoner |
| Live shopping | Bambuser-integrasjon |
| TikTok ads-publisher | Direkte publisering |

### 3.2 Områder der FastSpring er bedre
| Område | Vår mangel | Konsekvens |
|---|---|---|
| Trial-typer | 3 modi ikke first-class, ingen reactivation-vindu | Tap av konverteringer |
| Managed subscriptions | Ingen "charge on demand"-modus | B2B/usage-billing umulig |
| Pause | Mangler helt | Cancel-rate høyere |
| Cancellation survey | Mangler | Ingen churn-insight |
| Smart dunning | Ingen 1/3/5d retry, ingen account-updater, ingen soft/hard split | Mer ufrivillig churn |
| Notification-matrise | Ingen per-plan trial/payment/overdue/cancellation-toggle | Manuelt arbeid for hver plan |
| Embedded payment management | Mangler — kunde må til /min-side | Friksjon ved kort-bytte |
| Self-service portal (AMP) | Uferdig | Support-bør |
| Webhook log + replay UI | Spredt per PSP | Vanskelig debugging |
| Quote builder | Mangler — bare prisliste | Tap av B2B-deals |
| Plan change preview UI | Ingen preview-modal | Selger tør ikke endre |
| MRR-dashboard med Activation/Expansion/Contraction | Mangler | Ingen revenue-momentum-insight |
| Trial dashboard | Mangler | Ingen optimalisering |
| Multi-discount coupons + duration in periods | Mangler "X perioder så fall til full pris" | Mister rabatt-mønstre |
| Card-updater (Stripe service) | Ikke aktivert | 5–15 % unødvendig churn |
| Affiliate / split partner | Mangler | Ingen distribusjonsstrategi |
| Co-term groups | Mangler | B2B med flere subs blir kluss |

---

## 4. Tiltaks-roadmap for å bli bedre enn FastSpring

Prioritert etter ROI. Tall i parentes = grov kompleksitets-estimat (1 = halvdags task, 5 = uker).

### Fase 1 — "Stopp blødningen" (ufrivillig churn)
1. **Aktiver Stripe Account Updater** (1) — én linje i Stripe-dashboard + bekreft webhooks `payment_method.automatically_updated`. Forventet 5–15 % redusert involuntary churn.
2. **Smart retry-schedule** (2) — utvid `subscription-dunning.ts` med konfigurerbar retry-cadence per tenant (default 1/3/5d). Distinger soft vs hard decline via Stripe `decline_code` + Klarna error-koder. Hard → ikke retry, send "kortet er sperret"-flow.
3. **Notification-matrise per plan** (2) — fire toggle-bare maler (Trial Reminder, Payment Reminder, Overdue Notification ×4, Cancellation Reminder) i `shared/schema/membership.ts` + bygg `MembershipNotificationConfig`-UI. Knytt til eksisterende Resend/Twilio-flow.
4. **Pause-funksjonalitet** (3) — ny `paused` status i `MEMBERSHIP_STATUSES`, `resumeAt`-felt, scheduler-jobb for auto-resume + charge. API `POST /api/customer/subscriptions/:id/pause`/`/resume`. UI på `/min-side`. Webhook-events `subscription.paused`/`subscription.resumed`.

### Fase 2 — Konverterings-løft
5. **Tre trial-modi som first-class** (3) — utvid plan-modell med `trialMode: 'free_no_payment' | 'free_with_payment' | 'paid'` + `reactivationWindowDays`. Bygg "Reactivate trial"-flow i kundeportal.
6. **Trial-hopping-detektor** (2) — på `subscription.activated`-hendelse: query identity-graph for samme `customer_node_id` på tidligere trials samme plan. Hvis funnet → auto-block + audit-log. Bruk eksisterende fraud-stack.
7. **Embedded Payment Management** (4) — bygg JS-bibliotek `@matrixcore/payment-management` som tar `subscriptionId` + `authenticatedSessionUrl` og åpner modal med kort-CRUD. Bruk Stripe Elements internt. Whitelisting per Front i `connectors_installed`.
8. **Payment hierarchy** (2) — utvid `payment-policy.ts` med device-detection (User-Agent → Apple Pay øverst på Apple), geo-default (NO → Vipps øverst, SE → Klarna først), og MRU per `customer_node`.

### Fase 3 — Customer-success / retention
9. **Cancellation survey** (2) — modal i `/min-side` ved kansellering med 6 grunner + free-form. Lagre i ny `subscription_cancellation_responses`-tabell. Vis aggregert på admin-dashboard. Trigger AI-summary med Claude over fritekst-svar.
10. **Plan change preview API + UI** (3) — `POST /api/subscriptions/:id/preview-change` returnerer `{ prorationCharge, prorationCredit, netDue, effectiveAt, nextBillingAt }`. UI i admin og kundeportal med "Endre nå (proration)" / "Endre ved neste fornyelse" / "Endre uten proration".
11. **Renewal invoice-flow** (2) — eksisterende invoice-service + ny "Generate Renewal Invoice"-knapp i subscription-detalj. PDF-link + e-post + "Accept & Pay Now"-modal som hooker inn checkout-pipeline.
12. **Managed subscription-modus** (3) — nytt `billingMode: 'auto' | 'manual' | 'managed'` på plan. API `POST /api/admin/subscriptions/:id/charge` for selger-triggered charge. Brukbart for B2B usage-billing, tilskudd, sporadiske services.

### Fase 4 — Analytics & insight (skille oss fra FastSpring)
13. **MRR-dashboard med Existing/Activation/Expansion/Contraction-buckets** (3) — utvid `profit-engine.ts` med MRR-aggregering per dag. Bygg graf-komponent. Standardiser LTV = Avg MRR / Churn på dashboard.
14. **Trial-dashbord** (2) — signups by type, conversion rate, top produkter, by country, lifecycle stacked bar. Bruk eksisterende `cdp/predictions.ts` for forecast.
15. **Cohort + retention curves** (3) — månedlig cohort-tabell (acquisition month × retention %). Standard i SaaS-analytics, mangler hos FastSpring også på cohort-nivå.
16. **AI-drevet churn-forklaring** (2) — Claude leser cancellation-survey + behavior-pattern og foreslår 3 konkrete tiltak per tenant per uke. Dette er noe FastSpring **ikke har** — vår AI-first-stack gir oss et naturlig fortrinn.

### Fase 5 — B2B / partner-utvidelse
17. **Interactive quotes (IQ-modul)** (4) — quote-builder med pricing-komponenter (volum, term, add-ons), kunde-self-accept-flow, konvertering til ordre. Webhook `quote.created`/`accepted`. PDF-eksport.
18. **Split partner accounts / affiliate** (4) — `partner_accounts`-tabell, `split_rules` (% on revenue/sale, scoped by store/product/source). Trekke fra payout automatisk. Egen partner-portal som speil av ads-partner-portal.
19. **Co-term groups** (3) — gruppere flere subs på samme account til felles fornyelses-dato med proration. Webhooks `subscription.group.deactivated`.
20. **Manual approval-modus på checkout** (2) — utvid checkout-pipeline med `requiresApproval: true` for B2B-faktura med selger-godkjenning før fulfillment.

### Fase 6 — Operasjonell modenhet
21. **Sentralt webhook-log + replay UI** (3) — `webhook_events`-tabell på tvers av PSPs med status + manual resend + JSON-viewer. `/api/admin/webhooks/unprocessed`-endpoint for klient-replay.
22. **Payment-method-bredde** (per metode: 2–3) — eksplisitte adaptere/UX for SEPA, iDEAL, Bancontact via Stripe Payment Element. ACH for US-utvidelse. Nedprioritert til vi har internasjonale tenants.
23. **VIES + EU-wide VAT-validering** (2) — utvid `hmrc-vat-validation.ts` med VIES-API for EU-MVA-numre. Cache responses.

---

## 5. Hvor vi *enklere kan bli bedre enn FastSpring*

Disse er strukturelle fortrinn vi bør investere i, ikke etterligne:

1. **AI-drevet retention-coach** (vår AI-first vs FastSpring sin manuelle survey): Claude foreslår "vil du bytte plan?", "vil du pause?" basert på engasjement-signal (`scroll-engagement-signal.md`) før kunden klikker kansellér.

2. **Profit-aware pricing** (vår profit-engine vs FastSpring sin flate pris): unified pris-resolver kan tilpasse pris per cohort basert på faktisk margin og LTV-prediksjon — FastSpring har ikke kostpris-data.

3. **Cross-front identity & fraud** (vår identity-graph vs FastSpring sin per-store): kunder som svindler på ett Front blir flagget på alle. FastSpring sin MoR-fraud er per-store-isolert.

4. **Norsk regulatorisk dybde** (vår KID/NS 4102/Bokføringsloven vs FastSpring sin generiske invoicing): vi kan tilby fakturering som faktisk består Bokføringsloven-revisjon, ikke bare "ser ut som en faktura".

5. **Live Shopping + abonnement** (vår Bambuser vs ingen): konvertere live-viewere direkte til subscription i samme stream.

6. **Multi-tenant SaaS-modell** (vår plattform vs FastSpring sin enkelt-merchant): vi kan tilby plattformen *til* FastSpring-konkurrenter eller agencies som vil drive flere kunders abonnement-business.

7. **Decoupled storefront**: vår headless Ditt Produkt-storefront er en separat Vite-app. FastSpring låser deg til deres checkout-domene (`*.onfastspring.com`) eller embedded popup.

---

## 6. Konkret start-rekkefølge (anbefalt sekvens)

Hvis vi skal velge **fem** tasks å starte med i morgen for maks ROI:

1. **Stripe Account Updater** (1 dag) — låser inn 5–15 % churn-reduksjon umiddelbart
2. **Smart retry-schedule + soft/hard decline-split** (3 dager)
3. **Pause-funksjonalitet** (1 uke) — største enkelt-feature for å redusere unødvendig cancel
4. **Cancellation survey + AI-summary** (1 uke) — gir insight som driver alle videre tiltak
5. **MRR-dashboard med Activation/Expansion/Contraction-buckets** (1 uke) — gjør at vi kan måle effekten av (1)–(4)

Etter 4–6 uker har vi tatt igjen FastSpring på alle deres kjerne-funksjoner som faktisk betyr noe for våre tenants, samtidig som vi beholder strukturelle fortrinn (AI, multi-tenant, Norge-dybde, identitet-graf, profit-engine).

---

## 7. Filer for videre detaljering

- FastSpring raw docs: `.local/analyse-fastspring/docs/*.md` (36 filer)
- Skjermbilde av subscription-detalj-side: `attached_assets/screenshots/fastspring_com_subscription-management.png`
- llms-indeks med 250+ lenker: `.local/analyse-fastspring/llms.txt`
- Vår nåværende abonnement-stack: `server/services/subscription-*.ts`, `server/services/payments/`, `shared/schema/membership.ts`, `shared/schema/subscription-dunning.ts`
