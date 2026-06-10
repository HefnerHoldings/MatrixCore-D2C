# Performance Analytics — Demografisk Ytelse & Kampanjerapporter

## What & Why
Bygg komplett performance analytics-system som kobler annonseytelse til målgruppedata, landingssider og kreative elementer. Systemet skal svare på: "Hva fungerer på hvem?" med automatiserte rapporter og intelligente anbefalinger. Må bygges i både Admin (MatrixCORE) og Partner Portal (Ditt Selskap).

## Done looks like
- Daglig import av demografisk breakdown (alder, kjønn, region, enhet, plassering) fra Meta og Google Ads per annonsevariant
- Ytelsesmatrise i admin: kreativ × målgruppe → ROAS/CPA/CTR
- Landingsside-attribusjon: konverteringsrate per LP per trafikkilde
- Creative fatigue-deteksjon: automatisk varsling når ytelse faller over tid
- AI-genererte ukentlige kampanjerapporter med handlingsanbefalinger
- Targeting-forslag per kreativ basert på historikk
- Partner Portal: partnerne ser sin egen demografiske breakdown og LP-ytelse
- Alt i stone-palette, flat design, ingen blue/pink/purple

## Out of scope
- Faktisk budsjettstyring eller auto-budsjettallokering mot plattformene
- Annonsepublisering til Meta/Google (bare dataimport)

## Tasks

1. **Demografisk dataimport** — Utvid Google Ads og Meta API-integrasjonene til å hente alder/kjønn/region/enhet/plassering-breakdown per annonse. Lagre i ny `ad_demographic_performance`-tabell med daglig granularitet. Scheduler for daglig import.

2. **Landingsside-attribusjon** — Legg til `landing_page_id` i tracking-flyten. Koble UTM-captured sessions til spesifikke landingssider. Beregn konverteringsrate per LP per trafikkilde. Støtt A/B-testing mellom LPer for samme annonse.

3. **Ytelsesmatrise (kreativ × målgruppe)** — Ny admin-komponent som viser krysstabell: hook/tone/format vs aldersgruppe/kjønn/plassering med ROAS/CPA/CTR fargekoding. Drill-down til variant-nivå.

4. **Creative fatigue-deteksjon** — Algoritme som overvåker ytelsesfall over tid per variant. Varsler admin via notifikasjonssentral når ROAS faller >20% fra peak over 3+ dager. Foreslår handling (pause, refresh kreativ, ny målgruppe).

5. **AI kampanjerapport-motor** — Ukentlig AI-generert rapport: oppsummering av topp/bunn-varianter, demografiske funn, LP-ytelse, creative fatigue-advarsler, og 5+ konkrete handlingsanbefalinger. Lagres som rapport med historikk.

6. **Intelligent targeting-forslag** — Koble Playbook winning patterns til demografiske data. Når ny kreativ genereres, foreslå optimal målgruppe basert på: "Sosial proof-hooks har 3.2x ROAS hos kvinner 25-34 fra Facebook Feed."

7. **Partner Portal — Performance Analytics** — Ny fane i partner-portalen med: demografisk breakdown for partnerens trafikk, LP-ytelse, variant-ranking per målgruppe, og AI-anbefalinger tilpasset partnerens kampanjer.

## Relevant files
- `server/google-ads.ts`
- `server/facebook.ts`
- `server/services/ads-service.ts`
- `server/routes/ad-tracking.ts`
- `server/routes/ads.ts`
- `server/routes/partner.ts`
- `server/engines/analysis-engine.ts`
- `server/engines/playbook-engine.ts`
- `server/services/segment-service.ts`
- `server/scheduler/marketing-jobs.ts`
- `shared/schema/marketing.ts`
- `client/src/components/admin/KreativIntelligensTab.tsx`
- `client/src/pages/partner/PartnerPortal.tsx`
- `client/src/pages/partner/sections/Rapporter.tsx`
- `client/src/pages/partner/sections/AiAnalyse.tsx`
- `client/src/hooks/useUtmCapture.ts`
