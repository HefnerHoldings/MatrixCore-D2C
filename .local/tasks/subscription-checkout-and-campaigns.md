# Selg abonnement via skjema, med kampanjer per abo-regel

## What & Why
Gjør det mulig å selge abonnement direkte fra landingsside-skjemaene. Hvert
abonnement-tilbud (f.eks. "Første pakke gratis", "3 mnd til halv pris",
"Lojalitetsplan A med start 30%") skal være sin egen kampanje som kan
kobles til en eller flere landingssider/skjemaer. Når en kunde fyller ut
skjemaet på en kampanje-landingsside skal den første ordren opprettes som i
dag, og samtidig opprettes et internt abonnement med riktig plan og fase
fra kampanjen — slik at fornyelses-motoren tar over derfra.

## Done looks like
- En admin kan opprette en **abonnement-kampanje** som kobler én
  landingsside (eller bestill-variant) til én abonnement-plan og én
  start-fase (velkomsttilbud). Det skal være mulig å ha flere kampanjer per
  plan (f.eks. ulike velkomsttilbud for ulike kanaler).
- På publikums-siden viser landingssiden riktig pris, leveringsfrekvens og
  vilkår fra den koblede kampanjen, ikke hardkodede tall.
- Når kunden sender skjemaet, opprettes ordren som vanlig **og** et internt
  abonnement med `planId`, riktig start-fase, og `sourceOrderId` satt til
  ordren. Den første ordren blir parent for fremtidige fornyelser.
- Kampanjen følger med på ordren (utm/-felt + en eksplisitt
  `subscriptionCampaignId`-referanse) slik at attribusjon i Kampanje-Hub
  fortsatt fungerer og senere fornyelser kan tilordnes opprinnelig
  kampanje.
- Admin ser i kampanje-listen hvor mange abonnement hver kampanje har
  generert, hvor mange som er aktive, og hvor mange som er sagt opp.
- En "test-bestilling"-knapp i admin lar en operatør fyre av en testordre
  mot kampanjen for å verifisere at riktig plan/fase brukes.

## Out of scope
- Selve abonnement-motoren, planene, fasene og lojalitetstrappa (bygges i
  oppgave #190).
- Kunde-portalen for selvbetjent endring/oppsigelse (egen oppgave).
- A/B-test av flere kampanjer på samme landingsside (kan komme senere; v1
  er én aktiv kampanje per landingsside-rute).
- Dynamisk pris basert på lokasjon eller segment.

## Steps
1. **Datamodell.** Legg til `subscription_campaigns` (id, navn, planId,
   startPhaseId, status, gyldighetsperiode, beskrivelse, hero/copy-felt
   for visning på landingsside, slug). Legg til en kobling fra eksisterende
   `campaignPages`/`campaignLandingPages` (eller egen
   `subscription_campaign_pages`-tabell) til `subscription_campaigns`. Legg
   `subscriptionCampaignId` (nullable) på `orders` og på `subscriptions`.

2. **Resolver.** Lag en backend-funksjon `resolveOfferForRequest(req)` som
   gitt en landingsside-rute + utm-parametre returnerer
   `{ campaign, plan, startPhase, displayPrice, displayCycle, terms }`.
   Brukes både av landingssiden ved render og av `/api/order/create` ved
   innsending, slik at pris og plan alltid er konsistente.

3. **Skjema-endring.** Utvid `POST /api/order/create` til å akseptere en
   valgfri `subscriptionCampaignSlug` (eller å utlede den fra
   `landingPage`/`utm`). Hvis funnet: opprett ordren som i dag, og kall så
   abonnement-motorens `createSubscriptionFromOrder({ orderId, planId,
   startPhaseId, campaignId })` i samme transaksjon. Returner
   abonnement-id i svaret slik at takkesiden kan vise vilkårene.

4. **Front-end på landingssidene.** Oppdater
   `client/src/components/landing/OrderSection.tsx`,
   `client/src/pages/bestill.tsx`,
   `client/src/pages/landing/DynamicCampaignPage.tsx` og
   `client/src/components/landing/FilmPage-sections.tsx` slik at pris,
   leveringsfrekvens, antall-per-leveranse og "vilkår"-tekst hentes fra
   resolveren i steg 2 (server-rendret eller via et lite oppslags-API),
   ikke hardkodes. Behold dagens utseende; bare bytt kilde for tallene.

5. **Takkeside / kvittering.** På bekreftelses-skjermen og i den
   automatiske bekreftelses-e-posten/SMS-en: vis at dette er et
   abonnement, neste leveringsdato, hvordan kunden kan endre, og en lenke
   til kunde-portalen.

6. **Admin-UI for kampanjer.** Ny side under
   `client/src/pages/admin/_shell/` som lar en:
   - Opprette/redigere abonnement-kampanjer (velg plan, velg start-fase,
     skriv copy/pris-tekst, velg landingsside-kobling, sett aktiv/inaktiv).
   - Se liste over kampanjer med antall genererte abonnement, aktive nå,
     sagt opp, og estimert MRR.
   - Trykke "test-bestilling" som fyrer av en stub-ordre mot kampanjen
     uten å sende videre til Woo/faktura, for verifikasjon.
   Legg `data-testid` på alle interaktive elementer.

7. **Attribusjon i Kampanje-Hub.** Sørg for at fornyelses-ordrer fra et
   abonnement arver `subscriptionCampaignId` (og dermed riktig kampanje-
   tilskrivning), slik at LTV per kampanje blir korrekt i eksisterende
   rapporter. Oppdater Kampanje-Hub-aggregatene til å vise "fra
   abonnement"-bidrag separat fra førstegangs-ordre.

## Relevant files
- `client/src/pages/bestill.tsx`
- `client/src/components/landing/OrderSection.tsx`
- `client/src/pages/landing/DynamicCampaignPage.tsx`
- `client/src/components/landing/FilmPage-sections.tsx`
- `server/routes/orders.ts`
- `server/routes/campaign-pages.ts`
- `server/routes/campaign-hub.ts`
- `shared/schema/marketing.ts:128-145,832-960`
- `shared/schema/orders.ts:58-90,119-218`
- `client/src/pages/admin/_shell/AbonnementsMotoren.tsx`
