# Ads Partners — Rapporter og AI-analyse

## What & Why
Bygge sporingsrapport-backend og live AI-analyserapport for Ads Partners. Rapportene aggregerer all trafikkdata (sessions, sidevisninger, touchpoints, konverteringer, impression-events) filtrert på partner/kampanje/adset/variant/landingsside/tidsperiode. AI-analysen scorer og rangerer kampanjer, adsets og varianter, og gir klare anbefalinger med handlingspunkter.

### Rapportendepunkter
API-endepunkter som leverer:
- **Oversikt-KPIer**: Besøkende (totale + unike via visitorId), sidevisninger, konverteringer, konverteringsrate, inntekt, ROAS (hvis kostnad), sider per sesjon, snitt tid på side, bounce rate
- **Visninger og CTR**: Impressions fra piksel-endepunktet, CTR (klikk / visninger)
- **Nedbrytning per variant**: Ytelse for hver ad-variant med alle KPIer
- **Nedbrytning per adset**: Aggregert ytelse per adset med format-type
- **Nedbrytning per bannerstørrelse** (display): Ytelse per størrelse
- **Nedbrytning per plasseringstype** (content): Ytelse per placement
- **Landingsside-sammenligning**: Konverteringsrate, bounce rate, tid, scroll-dybde per landingsside
- **Daglige trender**: Tidsserie med besøk, konverteringer, inntekt per dag
- **Konverteringstrakt**: Landing → produktvisning → checkout start → kjøp

Alle endepunkter støtter filtrering: partnerId, campaignId, adSetId, variantId, landingPageUrl, period (7/30/90/egendefinert)

### AI-analyse
Endepunkt som bruker OpenAI til å analysere kampanjedata og returnere:
- **Scoring (0-100)** per kampanje, adset og variant:
  - Med kostnad: basert på ROAS, CPA, verdi per besøk
  - Uten kostnad: basert på konverteringsrate, CTR, engasjement, bounce rate
- **Rangering**: Sortert liste fra best til dårligst med tydelig merking
- **Anbefalinger**: Konkrete handlingspunkter som "Pause variant C (CTR 0.2%), alloker budsjett til variant A (ROAS 4.2x)"
- **Landingsside-sammenligning**: "Landingsside /lp/sol gir 23% bedre konvertering enn /lp/hud for native"
- **Type-sammenligning**: "Native gir bedre CTR (0.38%) enn display (0.11%)"
- Ingen vage konklusjoner — bare konkrete, handlingsbare råd

Partner-versjonen av AI-analyse begrenser data til partnerens tildelte kampanjer.

### Viktige regler
- Inntekt i hele kroner (NOK). formatCurrency deler IKKE på 100
- Revenue-regel: Tell ALLE ordrer unntatt cancelled, refunded, fraud_held, failed, woo_failed, woo_failed_permanent
- Logger-signaturen: logger.warn/info/error(tag, message, context?)

## Done looks like
- API-endepunkter for alle rapportdata med filtrering på partner/kampanje/adset/variant/landingsside/periode
- Nedbrytning per variant, adset, bannerstørrelse og plasseringstype
- Landingsside-sammenligning med konverteringsrate og engasjement
- AI-analyse-endepunkt som scorer, rangerer og gir handlingsbare anbefalinger
- Partner-begrenset versjon av alle endepunkter (kun tildelte kampanjer)

## Out of scope
- Frontend/UI (dekkes av egne oppgaver)
- Datamodell/schema (dekkes av oppgave 1)
- Sporings-URL/piksel-endepunkter (dekkes av oppgave 1)

## Tasks
1. **Aggregerte rapport-endepunkter** — Bygg API-ruter som aggregerer sessions, pageViews, touchpoints, conversions, impressionEvents per partner/kampanje/adset/variant med filtrering og tidsperiode. Inkluder KPIer, nedbrytning per variant/adset/størrelse/plassering, landingsside-sammenligning, daglige trender og konverteringstrakt.

2. **Partner-rapport-endepunkter** — Speilede endepunkter under /api/partner/ som begrenser all data til partnerens tildelte kampanjer via campaignAccess i partners-tabellen.

3. **AI-analyse-endepunkt** — Endepunkt som samler inn rapport-data, bygger en strukturert prompt med alle KPIer, sender til OpenAI, og returnerer scoring (0-100), rangering, og konkrete anbefalinger. Håndterer både med-kostnad og uten-kostnad-scenarioer. Cacher resultater i 15 minutter.

## Relevant files
- `server/routes/analytics.ts`
- `server/services/analytics-service.ts`
- `server/routes/partner.ts`
- `shared/schema/marketing.ts`
- `shared/schema/core.ts:152-206`
- `shared/schema/orders.ts:292-349`
