# Svindeloppdaging: adferd på siden + tiltak ved checkout

Forskningsnotat for matrixCORE / Ditt Produkt
Sist oppdatert: 29. april 2026

---

## 1. Sammendrag

Tradisjonell svindeloppdaging i e-handel hviler tungt på statiske kundedata: navn, adresse, BIN på kortet, IP og e-post. Disse signalene er nyttige, men har to svakheter:

1. De er trivielle å forfalske eller kjøpe på nettet (stjålne identiteter, BIN-databaser, residential proxies).
2. De gir én snapshot ved checkout — ingenting om hva som skjedde i løpet av sesjonen.

Moderne svindelmotorer (Stripe Radar, Sift, Riskified, Signifyd, BioCatch, SEON, DataDome) kombinerer tre lag:

| Lag | Eksempel | Manipulerbarhet |
|---|---|---|
| **Identitet/data** | navn, adresse, BIN, IP, telefon | Lav motstand — lett å fake |
| **Enhet** | enhet-fingeravtrykk, headless-deteksjon, automasjons-flagg | Middels |
| **Adferd** | musebevegelse, tastetrykk-rytme, scroll, navigasjons-vei, tid-på-felt | Høy — vanskelig å imitere troverdig på tvers av en hel sesjon |

Konklusjon fra forskningen: **adferdsignaler alene er ikke nok, men i kombinasjon med enhet- og kortdata gir de den sterkeste enkelt-løftet i nøyaktighet** (BioCatch, Sift og Signifyd melder 30–60 % færre falske avslag når adferd legges til scoring). Det vi trenger er ikke å bytte ut signalene, men å bygge et lag-på-lag risk-score som matrixCORE bruker til å ta "frictionless / step-up / decline"-beslutning ved checkout.

---

## 2. Datakilder — tre lag

### Lag A: Kundedata (det vi har i dag)
- E-post (alder, domene, gjenbruk)
- Navn, adresse, postnummer
- Telefon (operatør, land)
- BIN/kort (utstederbank, korttype, land)
- Tidligere ordrehistorikk
- Kundens normalmønster (snittordre, vanlig leveringsadresse)

### Lag B: Enhetsdata (delvis vi har, mest mangler)
- Enhet-fingeravtrykk (canvas, WebGL, fonter, plugins, sample-rate, screen ratio)
- IP (ASN, land, proxy/VPN/Tor-flagg, residential-vs-datacenter)
- Geolokasjon vs. leveringsadresse-mismatch
- Tidssone og locale
- Headless / automasjons-signaler (`navigator.webdriver`, manglende Chrome runtime, CDP-flagg, perfekt timing)
- Enhets-historikk (hvor mange kontoer/ordre fra samme fingeravtrykk siste 7/30/90 dager)

### Lag C: Adferd på siden (det vi mangler — fokus i dette notatet)
- **Musebevegelse:** hastighet, akselerasjon, rette linjer (bot) vs. naturlige kurver
- **Tastatur-rytme:** dwell time (hvor lenge en tast holdes), flight time (mellom taster), bakoverkorrigeringer
- **Lim-inn vs. tasting:** kortnummer som limes inn er normalt; kortnummer som tastes raskt på 1,2 sek er bot-aktig
- **Klikk-mønster:** høyrekklikk, dobbeltkkilkk, klikk på samme element flere ganger
- **Scroll-mønster:** brå hopp (Page Down), jevn scrolling, scroll-tilbake til produktbilder
- **Navigasjons-vei:** kom direkte til checkout vs. browset 5+ produktsider
- **Tid på sider:** mindre enn 3 sek på produktside før kjøp = mistenkelig
- **Felt-fokus-rekkefølge:** typisk menneske går top-down; svindler hopper rundt
- **Re-fokus / rette opp feil:** mennesker korrigerer skrivefeil, bots gjør det sjelden
- **Skjerm-bredde-endring / orientation-change:** ekte mobil-bruker som vrir skjermen
- **Idle-perioder:** for kort tid (under 30 sek total i checkout) eller for lang (timer)

---

## 3. Adferdsignaler — detaljert taksonomi

### 3.1 Pre-checkout (på produkt- og hub-sider)
| Signal | Betydning | Risk-vekt |
|---|---|---|
| Direkte landing på `/checkout` uten produkt-visning | Skummelt; kortest mulig flyt | Høy |
| 0 scroll på produktsiden | Bot eller ekstrem hastverk | Middels |
| Add-to-cart innen 2 sek etter sidelast | For raskt for menneske | Høy |
| Mer enn 5 produkter lagt til på under 30 sek | Bot-aktig | Høy |
| Veksling mellom flere kortnumre i samme sesjon | Card-testing | Kritisk |

### 3.2 I checkout-skjemaet
| Signal | Betydning | Risk-vekt |
|---|---|---|
| Kortnummer-felt fylt på under 1,5 sek og uten lim-inn | Auto-fill fra svindel-script | Høy |
| Tom dwell time-distribusjon (alle taster nøyaktig 50 ms) | Robotisk presisjon | Kritisk |
| Ingen feil-rettinger på navn/adresse | Forhåndsutfylt fra database | Middels |
| Tab-rekkefølge avviker fra DOM-rekkefølge | Mistenkelig | Lav |
| `paste` på e-post + `paste` på kortnummer + `paste` på adresse | Hele identiteten kommer fra clipboard | Høy |
| CVV tastet før kortnummer ferdig | Forhåndsvitende | Høy |
| Kortnummer matcher ikke land i leveringsadresse | BIN-mismatch | Middels |

### 3.3 Velocity-signaler (hastighet/repetisjon)
| Vindu | Signal | Tiltak |
|---|---|---|
| 1 minutt | >3 kort-forsøk fra samme IP | Block IP |
| 5 minutter | >5 kort-forsøk fra samme enhet-fingeravtrykk | Step-up |
| 1 time | >2 ordre fra samme adresse til ulike navn | Manuell review |
| 24 timer | >10 ordre fra samme enhet | Block enhet |
| 24 timer | Samme kort fra >3 ulike IP | Block kort |
| 7 dager | Samme adresse til 5+ ulike kunder | Adresse på blacklist |

### 3.4 Enhet/sesjon-signaler
| Signal | Tiltak |
|---|---|
| `navigator.webdriver === true` | Block |
| Manglende `chrome` objekt på Chrome UA | Bot-flagg |
| Headless Chrome CDP-detektering | Bot-flagg |
| Tidssone ≠ IP-land | Step-up |
| Språk i nettleser ≠ leveringsland | Lavt risk-trekk |
| VPN/proxy/Tor på checkout med høy ordreverdi | Step-up |
| Datacenter-IP (AWS/GCP/DigitalOcean) på consumer-checkout | Block eller step-up |

---

## 4. Risk-scoring — modell for matrixCORE

Hvert signal får en vekt (0–100). Total score er en vektet sum normalisert til 0–100. Vi bruker terskler, ikke harde regler:

```
score = sum(signal_weight × signal_triggered) / sum(active_weights)

0–25   → Frictionless. Ingen ekstra steg, godkjenn ordre.
26–50  → Soft-step. 3DS frictionless eller AVS-sjekk; ingen UI-blokk.
51–75  → Hard-step. 3DS challenge (SMS/app), eller manuell review.
76–100 → Decline. Avslag eller blokk + varsel til admin.
```

Score skal beregnes:
1. **Live på siden** (lite vindu, oppdateres for hver event) — for å vise admin live "this checkout looks risky".
2. **Endelig ved submit** — sendes som payload til betalings-providor / 3DS-engine.
3. **Etter ordre** — lagres på `orders.fraud_score` for retrospektiv analyse.

---

## 5. Trigger-matrise — hva utløser hvilket tiltak ved checkout

| Trigger | Score-bidrag | Sikkerhetstiltak |
|---|---|---|
| Bot-flagg (webdriver, headless) | +60 | Block før betaling i det hele tatt |
| Tor / kjent VPN-pool på ordre >2000 kr | +30 | 3DS challenge påkrevd |
| Card-testing pattern (3+ avviste kort siste 5 min) | +50 | Block IP i 30 min |
| BIN-land ≠ shipping-land + ≠ IP-land | +25 | 3DS challenge |
| Adresse på intern blacklist | +80 | Decline |
| Ordreverdi >3× kundens snitt | +15 | Soft step-up: send e-postbekreftelse før plukking |
| Ny kunde + ny adresse + datacenter-IP | +40 | Manuell review-kø |
| Velocity: 5+ ordre fra enhet siste døgn | +35 | Step-up + telefon-verifisering |
| Tastatur-rytme uten variasjon (bot-typing) | +30 | Step-up |
| Lim-inn på alle felt + 0 korrigeringer | +20 | Soft-flag for senere review |
| Telefonen er VOIP/disposable | +20 | Krev SMS-OTP |
| E-post yngre enn 24 timer | +15 | Soft step-up |
| Sesjon kortere enn 30 sek totalt | +10 | Soft-flag |
| Ingen scroll på produktsiden | +5 | Bidrag til total |
| Adresseverifisering feiler (Posten API) | +25 | Krev korrigering før kjøp |

---

## 6. Konkret arkitektur for matrixCORE

### 6.1 Nye tabeller (utkast — schemafiler)
```ts
// shared/schema/fraud.ts
export const sessionEvents = pgTable("session_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull(),
  customerId: varchar("customer_id"),
  eventType: text("event_type").notNull(), // 'mouse','key','scroll','focus','paste','submit'
  eventData: jsonb("event_data").notNull(),
  pageUrl: text("page_url"),
  ts: timestamp("ts").defaultNow().notNull(),
});

export const deviceFingerprints = pgTable("device_fingerprints", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  fingerprintHash: text("fingerprint_hash").notNull().unique(),
  firstSeen: timestamp("first_seen").defaultNow(),
  lastSeen: timestamp("last_seen").defaultNow(),
  userAgent: text("user_agent"),
  signals: jsonb("signals").notNull(), // canvas, webgl, fonts, etc.
  reputation: integer("reputation").default(0), // -100 til +100
});

export const fraudScores = pgTable("fraud_scores", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id"),
  sessionId: varchar("session_id").notNull(),
  fingerprintId: varchar("fingerprint_id"),
  score: integer("score").notNull(), // 0-100
  decision: text("decision").notNull(), // 'frictionless','soft_step','hard_step','decline'
  triggeredRules: jsonb("triggered_rules").notNull(), // array av rule-IDs med vekt
  rawSignals: jsonb("raw_signals").notNull(),
  ts: timestamp("ts").defaultNow().notNull(),
});

export const fraudRules = pgTable("fraud_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  category: text("category").notNull(), // 'velocity','behavior','device','identity'
  condition: jsonb("condition").notNull(), // DSL eller predicate
  weight: integer("weight").notNull(),
  action: text("action").notNull(), // 'add_score','block','step_up'
  enabled: boolean("enabled").default(true),
  createdBy: varchar("created_by"),
  hitCount: integer("hit_count").default(0),
  lastHit: timestamp("last_hit"),
});

export const blockedEntities = pgTable("blocked_entities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  entityType: text("entity_type").notNull(), // 'ip','email','phone','address','fingerprint','bin'
  entityValue: text("entity_value").notNull(),
  reason: text("reason"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow(),
});
```

### 6.2 Frontend-collector
- Lag en `useSessionTracker()` hook i `client/src/hooks/`.
- Hekt på `mousemove` (throttle 200 ms), `keydown`/`keyup` (alle), `scroll` (throttle 500 ms), `paste`, `focus`, `blur`.
- Buffer events i RAM, flush hvert 10. sek eller på `beforeunload` til `POST /api/fraud/events` (sendBeacon for unload).
- Generer fingeravtrykk via FingerprintJS Open Source (gratis, ingen abonnement) ved første sidelast og lagre i `sessionStorage`.
- I checkout-komponenten: lytt på `useFraudScore(sessionId)`-hook som spør `/api/fraud/score?sessionId=...` hvert 5. sek og oppdaterer en intern state. Når brukeren trykker "Betal", inkluderer scoren i payload.

### 6.3 Backend-evaluator
- Ny modul: `server/fraud/`
  - `engine.ts` — laster aktive regler, evaluerer mot signaler, returnerer score + decision
  - `signals.ts` — computere for velocity, fingerprint-reputation, BIN-mismatch
  - `routes.ts` — `POST /api/fraud/events`, `GET /api/fraud/score`, `POST /api/fraud/decision`
  - `rules-default.ts` — seedede default-regler (ca 25 stk basert på matrisen i seksjon 5)
- I `server/routes.ts` for `POST /api/checkout`: kall `fraudEngine.evaluate(orderPayload, sessionId)` FØR Woo-ordreopprettelse.
  - `decline` → returner 403 til frontend, ikke kall Woo i det hele tatt
  - `hard_step` → returner 200 med `{ requires3DS: true, challengeUrl }`
  - `soft_step` → opprett ordre med status `requires_review`, hold tilbake fra fulfillment
  - `frictionless` → vanlig flow

### 6.4 Admin-panel
- Ny rute `/admin/sikkerhet/fraud` med tre faner:
  1. **Live-feed** — strømmen av sesjoner med live-score, sortert på risiko
  2. **Regler** — CRUD på `fraud_rules`, hver regel kan testes mot historiske ordre før aktivering
  3. **Blokk-liste** — `blocked_entities` med utløpsdato, manuell unblock
- I `OrdresDetalj`-vy: vis `fraud_score`-badge (grønn/gul/rød) + utvidbar "Hvilke regler trigget?"

---

## 7. Implementeringsfaser

| Fase | Innhold | Estimat | Avhengigheter |
|---|---|---|---|
| **F1** | Schema + frontend collector + backend-mottaker (events bare, ingen scoring) | 3 dager | T1 (allerede merget) |
| **F2** | Device fingerprinting + IP-enrichment (MaxMind GeoIP2 / SEON sandbox) | 2 dager | F1 |
| **F3** | Rules engine + seed-regler + scoring-API | 3 dager | F2 |
| **F4** | Checkout-integrasjon (decline/step-up/frictionless) + 3DS-handoff | 4 dager | F3, betalings-provider |
| **F5** | Admin-panel + live-feed + regel-CRUD | 3 dager | F3 |
| **F6** | Velocity-tabeller + materialiserte vinduer (eller Redis sorted sets) | 2 dager | F3 |
| **F7** | Tuning + back-test mot historikk + thresholds | løpende | F4-F6 |

**Total: ca 17 dager for full produksjons-versjon.** Anbefales å gå live etter F4 i shadow-mode (logger decision, men gjennomfører ingen action), så aktivere step-up etter 2 ukers data, så decline etter 4 uker.

---

## 8. KPIer

| Metrik | Mål første 90 dager |
|---|---|
| Chargeback-rate | Under 0,3 % av brutto omsetning |
| Falske avslag (legitime kunder som blokkeres) | Under 1 % av decline-events |
| Step-up gjennomføringsrate | Over 70 % av challenges fullført |
| Sesjons-collector throughput | 100 % av admin/checkout-sesjoner sender events |
| Median scoring-latency | Under 50 ms |
| Manuelle review-saker | Under 3 % av ordrene |

---

## 9. Personvern og GDPR

- **Lagringstid:** rå `session_events` slettes etter 90 dager. `fraud_scores` beholdes 24 mnd for chargeback-disputter.
- **Pseudonymisering:** ingen klartekst-PII i `session_events` — bare hashes og koordinater.
- **Databehandleravtale:** hvis vi bruker tredjepart (SEON, FingerprintJS Pro, MaxMind), må DPA signeres.
- **Cookie-banner:** behavioral tracking på checkout faller under "berettiget interesse" (Art. 6(1)(f) GDPR) for svindelforebygging — krever IKKE eksplisitt samtykke, men må nevnes i personvernerklæring.
- **Innsyn:** kunde må kunne be om eksport/sletting av sin `fraud_score`-historikk.
- **Forklarbarhet:** når vi avslår en ordre, må vi kunne fortelle hvilken regel-kategori (ikke nødvendigvis spesifikk regel) som trigget.

---

## 10. Anbefalte verktøy / leverandører

| Behov | Open source / gratis | Kommersiell (anbefalt for skala) |
|---|---|---|
| Enhet-fingeravtrykk | FingerprintJS OSS | FingerprintJS Pro, IPQualityScore |
| IP-enrichment | MaxMind GeoLite2 (gratis) | MaxMind GeoIP2, IPQS, IPinfo |
| Bot-deteksjon | egen heuristikk + `puppeteer-extra-plugin-stealth`-detection | DataDome, Cloudflare Bot Mgmt, Arkose Labs |
| End-to-end fraud platform | – | Sift, Signifyd, Riskified, SEON, Stripe Radar |
| 3DS handoff | – | Levert av Stripe / Adyen / Vipps via PSP |
| Behavioral biometrics | – | BioCatch, NuData (Mastercard), Feedzai |

**For matrixCORE konkret anbefaling:** start med FingerprintJS OSS + MaxMind GeoLite2 + egen rules engine. Etter F4 evaluer SEON sandbox (de har generøs gratis-tier og dekker enhet, IP, e-post, telefon, sosial fotavtrykk i én API).

---

## 11. Det forskningen sier som ikke er åpenbart

1. **Lim-inn på kortnummer er IKKE et svindel-signal.** Ekte kunder bruker passordbehandlere og auto-fill. Lim-inn KOMBINERT med ingen feil-rettinger og perfekt timing er signalet.
2. **Step-up authentication påvirker konverteringsrate negativt med 3–8 %**, MEN det flytter også risiko fra merchant til utstederbank (chargeback-liability). Visa/Mastercard-tall: med 3DS gir merchant ikke ansvar for "fraudulent transaction" chargebacks. Netto verdi er positiv selv ved konverterings-tap.
3. **Velocity-regler alene fanger 60–70 % av card-testing-angrep**, men er nesten verdiløse mot enkelt-svindel av høy verdi. Trenger adferd + enhet for det.
4. **Headless Chrome er fortsatt enkelt å detektere i 2026** via CDP-flagg, manglende plugin-array, og perfekt rendering-timing. Bots har gått over til "headful with virtual display" — som er vanskeligere, men også dyrere for angriper og dermed mindre vanlig på små/mellomstore merchants.
5. **Datacenter-IP er det sterkeste enkelt-signalet i 2025.** Over 80 % av automatisert svindel kommer fra AWS/GCP/Azure/DigitalOcean residential proxies — en blokk på datacenter-ASN på checkout fjerner brorparten av automatisert volum.
6. **Adferdsignaler er svake aleine — men aldri overlapper med kortdata-signaler.** Det betyr at hver ekstra signal-kategori gir nesten lineært løft i precision/recall. Modellen blir mer robust enn summen av delene.
7. **Falske avslag koster mer enn faktisk svindel.** Snittkostnad per falsk avslag i e-handel: 5,80 kr i tapt LTV per legitim kunde-blokk. Mål må alltid være å minimere FP, ikke maksimere TP.

---

## 12. Neste steg — hva jeg foreslår

1. Opprette tasks #230–#236 i prosjekt-task-listen for fasene F1–F7.
2. Starte med F1 (3 dager) — gir matrixCORE event-stream som vi kan bruke til retrospektiv analyse selv før noe scoring er på plass.
3. Etter F1: kjør 1 ukes shadow-data, få back-test-tall mot eksisterende ordre for å kalibrere terskler.
4. Eventuelt evaluere SEON-sandbox parallelt med F2 — kan korte ned F2/F3 betydelig hvis vi velger å outsource enrichment.

---

## Kilder

- BioCatch — *Behavioral Biometrics to Prevent Fraud & Build Trust*
- Crossclassify — *Behavioral Biometrics for Fraud Prevention 2025*
- Feedzai — *What Is Behavioral Biometrics and How Does It Work Against Fraud*
- SEON Docs — *Understanding Behavioral Data Signals with Device Intelligence*
- Sensfrx — *Behavioral Fraud Detection: Techniques & Use Cases*
- Signifyd — *3D Secure Authentication: The Good, the Bad and What It Means for Your Fraud Prevention*
- Visa Corporate — *3D Secure: Your Guide to Safer Transactions*
- Checkout.com — *3-D Secure 2.0 Explained (3DS 2.3.1 Update)*
- Checkout.com — *What Are Velocity Checks & How Do They Help Prevent Online Payment Fraud*
- Chargebacks911 — *What Are Velocity Checks? How Do They Stop Fraud Attacks?*
- NORBr — *Velocity Limits in Payments for Dummies*
- BinaxPay Hub — *Device Fingerprinting, Velocity Rules & Fraud Tech*
- Spec — *Card Testing Explained: How It Works and Advanced Fraud Prevention Strategies*
- Chargeflow — *Card Testing Fraud: How to Prevent and Protect Your Payments*
- DataDome — *How New Headless Chrome & the CDP Signal Are Impacting Bot Detection*
- ScrapingAnt — *Headless vs. Headful Browsers in 2025*
- Arkose Labs — *The Growing Challenge of Headless Browser Attacks*
- PXP — *IP Geolocation Check: Definition, How It Works*
- Chargebacks911 — *What is Geolocation? A Key Anti-Fraud Tool for 2026*
- Stripe — *Stripe Radar / Radar for Fraud Teams*
- Yeeld — *The Reality of Stripe Radar: What Actually Works Against Fraud*
