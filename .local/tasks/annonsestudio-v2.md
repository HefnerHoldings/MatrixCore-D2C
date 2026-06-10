# Annonsestudio v2 — Quick Launch + AI-drevet Dashboard

## What & Why
Annonsestudio har i dag en 4-stegs wizard (Vinklinger → Kopi → Grafikk → Preview) som er bra for grundig kreativ produksjon, men for tung for rask testing av nye vinklinger. Kampanjeanalysen viser data, men mangler proaktive AI-anbefalinger om hva som fungerer og hva som bør endres.

Målet er å gjøre det mulig å gå fra idé til testbar annonse på under 2 minutter, og å få AI-drevet innsikt rett i dashboardet.

## Done looks like
- **Quick Launch**: Fra Kampanjer-oversikten kan man klikke «Hurtigtest» → skrive en kort beskrivelse → AI genererer 2-3 varianter (tekst + anbefalt vinkel) → kampanje opprettes automatisk med UTM-tagger → tracking-URLer klare til å kopiere direkte inn i annonseplattform
- **AI Performance Panel**: I kampanjeoversikten vises et sammendrag fra AI med: toppvariant, bunnvariant, anbefalt handling (skaler/pause/juster), og ukentlig trend
- **Proaktive varsler**: Når en variant har brukt over budsjettgrensen uten konvertering, eller når ROAS faller under terskel, vises et varsel i dashboardet
- **Rask kopieringsflyt**: Hver variant har en «Kopier alt»-knapp som kopierer headline, tekst, CTA og tracking-URL til utklippstavlen

## Out of scope
- Direkte publisering til Meta/Google/VG (krever platform-API-oppsett)
- Endringer i den eksisterende 4-stegs kreative wizard (beholdes som «Avansert»-modus)
- Admarket.no-integrasjon (egen oppgave)
- Endring av databaseskjema for ad_campaigns/ad_creatives (bruk eksisterende tabeller)

## Tasks
1. **Quick Launch-flyt** — Ny knapp «Hurtigtest» i KampanjerDashboard som åpner en forenklet dialog: ett tekstfelt + plattformvalg → AI genererer kampanje med 2-3 varianter, auto-UTM-tagger, og tracking-URLer. Lagre i eksisterende ad_campaigns/ad_creative_variants-tabeller.

2. **AI Performance Panel** — Nytt panel øverst i kampanjeoversikten som viser AI-generert sammendrag av siste 7 dagers ytelse: toppvariant, bunnvariant, anbefalt handling, og kort forklaring. Bruk eksisterende `analyzeAdPerformance`-funksjonen fra anthropic.ts og cache resultatet.

3. **Proaktive varsler** — Vis varsler i dashboardet basert på enkle regler: variant med spend > X uten konvertering, ROAS under terskel, eller CTR-fall. Beregnes server-side i sync-performance-endepunktet.

4. **Kopier alt-knapp** — For hver variant i kampanjedetaljvisningen: knapp som kopierer headline, primærtekst, CTA og full tracking-URL til utklippstavlen i et format klar for innliming i annonseplattform.

## Relevant files
- `client/src/components/admin/KampanjerDashboard.tsx`
- `client/src/components/admin/CampaignAnalysisTab.tsx`
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `server/routes/ads.ts`
- `server/anthropic.ts:1553`
- `shared/schema.ts:1783-1985`
- `server/scheduler/marketing-jobs.ts`
