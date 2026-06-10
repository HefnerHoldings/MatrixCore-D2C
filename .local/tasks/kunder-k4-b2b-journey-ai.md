# Kunder K-4: B2B, kreditt, journey map og AI-insights

## What & Why
Siste lag: dedikert B2B-Kunde360 med bedrifts-hierarki og kreditt, AR-aging, visuell Customer Journey Map, AI-genererte kvalitative kundeprofiler (Orb), look-alike-segmenter via cluster-analyse, og prediktive churn-alerts som pinger admin når en kunde faller under helse-terskel.

## Done looks like
- **B2B-Kunde360-variant**: når `customer_type = 'b2b'` rendres en alternativ drawer med bedrift som rot, kontaktpersoner som barn (egen `customer_contacts`-tabell eller relasjon via `parent_customer_id`), felles ordre/faktura/kreditt-visning.
- **Kreditt-grense + AR-aging**: viser `credit_limit_ore` (fra K-1), brukt kreditt, tilgjengelig, og aging-buckets (0–30 / 30–60 / 60+ dager) basert på åpne fakturaer. Faktura-flyt sjekker kreditt før godkjenning.
- **Bedrifts-hierarki**: parent/child-orgnummer-relasjon, viser konsern-rollup på toppen.
- **Bedrifts-prislister**: eksponerer eksisterende prisliste-kobling i Kunde360 som widget.
- **B2B-portal-roller**: innkjøper vs. godkjenner i kundeportalen — admin kan tildele rolle pr kontaktperson.
- **Customer Journey Map**: ny fane i Kunde360 som viser visuell tidslinje (touchpoints + ordre + kommunikasjon + survey-respons + health-snapshots) i kronologisk swimlane.
- **AI Customer Insights**: Orb genererer kvalitativ profil pr kunde ("kjøper helst i januar, foretrekker e-post, klikker mest på ingrediens-avsnitt") basert på touchpoints + ordre + kommunikasjon. Cachet pr kunde, regenereres på explicit request eller ukentlig.
- **Look-alike-segment**: gitt et eksisterende segment, finn topp N kunder som ligner mest via cluster-analyse (gjenbruk `visitor_cluster` eller k-means over feature-vektor). Tilgjengelig som knapp i SegmentBygger.
- **Predictive Churn-alert**: scheduler-job som pinger admin (push/e-post/inbox-notification) når en kunde faller under konfigurert health-terskel siste 7 dg.
- **A/B-test-rapport på kunde-nivå**: viser hvilke varianter en kunde har blitt eksponert for og hvordan de konverterte (joiner `experiment_assignments`).

## Out of scope
- Bygge en helt ny ML-pipeline — bruk eksisterende cluster-data og enkle features.
- Endringer i K-1/K-2/K-3 områder.

## Steps
1. **B2B-datamodell** — `customer_contacts`-tabell (eller `parent_customer_id` + rolle-felt), portal-roller. Migration via `db:push`.
2. **B2B-Kunde360-variant** — Conditional rendering i `Kunde360Drawer` når `customerType === 'b2b'`, ny layout med bedrift som rot.
3. **Kreditt + AR-aging** — Widget i B2B-Kunde360, query mot åpne fakturaer med aging-buckets, kreditt-sjekk-hook i faktura-godkjennings-flyt.
4. **Bedrifts-hierarki + prisliste-widget** — Parent/child-visning, prisliste-info fra eksisterende modul.
5. **B2B-portal-roller** — Admin-UI for å tildele rolle pr kontaktperson, portal-side respekterer rolle (innkjøper kan bestille, godkjenner må godkjenne).
6. **Customer Journey Map-fane** — Ny fane som henter alle touchpoints/ordre/kommunikasjon/surveys/health-snapshots og rendrer som swimlane-tidslinje.
7. **AI Customer Insights** — Service som bygger prompt fra kunde-data, kaller Orb/Claude, cacher i ny `customer_ai_insights`-tabell. Widget i Kunde360.
8. **Look-alike-segment** — Backend-service: gitt segment-IDs, beregn feature-vektor for medlemmene, finn nærmeste naboer i hele kundebasen, returnér topp N. Knapp + modal i SegmentBygger.
9. **Predictive Churn-alert** — Daglig scheduler-job som differ health mot snapshot 7 dg tilbake, sender notifikasjon hvis fall > terskel. Konfig i `system_settings`.
10. **A/B-rapport pr kunde** — Widget i Kunde360 som joiner `experiment_assignments` med konverterings-events for kunden.

## Relevant files
- `client/src/pages/admin/_shell/Kunde360Drawer.tsx`
- `client/src/pages/admin/_shell/SegmentBygger.tsx`
- `server/services/segment-service.ts`
- `server/services/identity-graph.ts`
- `shared/schema/orders.ts`
- `shared/schema/billing.ts`
- `shared/schema/intelligence.ts`
- `server/scheduler/`
