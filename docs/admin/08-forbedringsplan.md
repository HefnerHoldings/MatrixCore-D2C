# Forbedringsplan

Status på forbedringer i navngivning, definisjoner og brukbarhet.

Statuskoder:
- ⬜ Ikke startet
- 🟨 Under arbeid
- ✅ Implementert
- ❄️ Utsatt / ikke prioritert

---

## A. Quick wins (umiddelbar forbedring)

### A1. Bytt "Konvertering" → "Salg" på Dashboard ✅
- **Problem:** Samme ord brukt om antall ordrer (Dashboard) og firede CAPI-events (Analyse)
- **Løsning:** På Dashboard: bruk "Salg" om antall paid ordre. La "Sporet konvertering" være forbeholdt CAPI-events i Analyse.
- **Berørte filer:** `DashboardTab-widgets.tsx`, `DashboardTab-sections.tsx`

### A2. Norske statuslabels på ordrer ✅
- **Problem:** Tekniske statuser (pending, processing, …) vises rått til brukere
- **Løsning:** Sentralisert labels-fil `shared/admin-labels.ts` brukes i alle order-relaterte komponenter
- **Berørte filer:** `OrdersTab-*.tsx`, `OrderDetailDialog`

### A3. Tooltip-er på alle omsetningsstall ✅
- **Problem:** Brukere vet ikke hvilken omsetningsdefinisjon som brukes
- **Løsning:** Hjelpe-ikon (i) ved siden av hvert tall som forklarer formelen
- **Berørte filer:** Dashboard-widgets, Salg-oversikt

### A4. Ny "Begreper"-fane i admin ✅
- **Problem:** Ingen sentral definisjonsside
- **Løsning:** Ny side under System-seksjonen med ordlisten, modell-forklaringer og lenker til docs
- **Berørte filer:** Ny `BegreperTab.tsx`, registrering i admin-index

---

## B. Mellomstore forbedringer

### B1. Norske trafikk-kategorier i UI ✅
- **Problem:** `ai_search`, `organic` osv. vises rått
- **Løsning:** TRAFFIC_CATEGORY_LABELS i shared/admin-labels.ts
- **Status:** Implementert via labels-fil; konkrete UI-steder kan adopteres gradvis

### B2. Attribusjons-modell-merking
- **Problem:** Brukere vet ikke om de ser first-touch eller last-touch
- **Løsning:** ATTRIBUTION_MODEL_LABELS + tooltip-tekster eksisterer i labels-fil
- **Status:** ⬜ Adoptering i UI gjenstår

### B3. Refusjons-events til Meta/Google
- **Problem:** Når en ordre kanselleres etter konvertering er firet, sendes ingen refusjons-event
- **Løsning:** Utvid delayed-conversion til å sende `Refund` event ved status `cancelled`/`refunded`
- **Status:** ⬜

### B4. Splitt fbPurchaseFired → metaFiredAt + googleFiredAt
- **Problem:** Ett flag dekker bare én plattform
- **Løsning:** To timestamp-felter, vises i ordredetalj
- **Status:** ⬜ Krever DB-migrering — utsatt til neste større release

---

## C. Større endringer (utsatt)

### C1. Database-views v_bestillinger og v_salg ❄️
- **Problem:** Hver rapport definerer status-filter på nytt
- **Løsning:** SQL-views som alle bruker
- **Status:** ❄️ Avhenger av at vi vil ha PostgreSQL-views vedlikeholdt i kode

### C2. Slå sammen touchpoints + funnel_events ❄️
- **Problem:** Overlappende datamodell
- **Løsning:** Én tabell `user_actions` med `actionType` og `isFunnelStep`
- **Status:** ❄️ Migreringsrisiko for høy nå

### C3. Cross-device matching ❄️
- **Problem:** Mobil-klikk + PC-kjøp gir to visitorIds
- **Løsning:** Server-side hash av IP+UA + telefon for å koble visitor-profiler
- **Status:** ❄️ Personvernavklaring må gjøres først

### C4. Automatisk pruning av gamle events ❄️
- **Problem:** `page_views`, `touchpoints` vokser uten begrensning
- **Løsning:** Daglig job som sletter eldre enn definerte retensjonsregler
- **Status:** ❄️ Vurder når tabellene blir store

---

## D. Implementasjonsnotater

Endringer som dukket opp underveis i implementasjonen, og som ikke var i den opprinnelige planen, dokumenteres her etter hvert som de kommer:

(Fylles inn ettersom arbeidet skrider frem.)

### D1. Sentralisering via `shared/admin-labels.ts`
- Etablert som ettpunkt for alle UI-labels relatert til admin-statuser, omsetning, attribusjon og trafikk
- Inkluderer typede konstanter slik at TS-kompilatoren fanger feilstavet status
- Eksporterer hjelpefunksjoner: `getOrderStatusLabel`, `getOrderStatusVariant`, `getTrafficCategoryLabel`

### D2. Begreper-fanen er plassert under System-seksjonen
- Original plan var egen rute `/admin/begreper`, men admin bruker fane-navigasjon
- Lagt inn som fane i admin-indexen for konsistens

### D3. Tooltip-system bruker eksisterende ui/tooltip
- Bruker shadcn-baserte Tooltip-komponenter som allerede finnes i `client/src/components/ui/`
- Ingen nye dependencies

### D4. Norske statuslabels — endringer fra forrige sett
Følgende status-labels endret seg under refaktoreringen for konsistens:
- `pending`: "Venter" → "Mottatt"
- `processing`: "Behandles" → "Betalt" (med ny blå farge for å visuelt skille fra mottatte)
- `completed`: "Fullført" → "Levert"
- `fraud_held`: "Svindelsjekk" → "Til vurdering"
- `failed`: "Feilet" → "Mislyktes"
- Lagt til `refunded`: "Refundert" (manglet tidligere)

### D5. PAID_ORDER_STATUSES holdt synkronisert med backend
- Backend SQL bruker `status IN ('processing', 'completed')` for paid-queries
- `shipped` finnes i typedefinisjon men brukes ikke i omsetnings-aggregeringer
- `PAID_ORDER_STATUSES` i `shared/admin-labels.ts` reflekterer dette med en kommentar

### D6. Begreper-fanen registrert som SystemSection
- `client/src/components/admin/SystemSeksjon.tsx`: ny `begreper`-section
- `client/src/pages/admin/index.tsx`:
  - Lagt til i `SECTION_SUB_ITEMS.system` med Brain-ikon
  - Lagt til i `resolveInitialTab` legacyMap, `resolveSubSection` subMap, og `handleNavigate` (både `tabMap` og `subSectionMap`) for å støtte programmatisk navigasjon
  - Aliaser: `begreper`, `glossary`, `ordliste`
- `client/src/App.tsx`: `/admin/begreper` lagt til admin-stiens katalog
