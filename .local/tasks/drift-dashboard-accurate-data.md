# Gjør Drift-dashbordet ærlig og presist

## What & Why
Drift-panelet (Systemstatus, WooCommerce, Svindelmotor) viser ekte data fra
databasen, men tallene er beregnet og presentert på en måte som villeder
driftsansvarlig. «0%» vises både når alt er feilet og når ingenting har
kjørt, «Krever oppmerksomhet» trigges av normalt køarbeid, og
sendingsraten for konverteringer regnes mot avbestilte/utgåtte rader. Vi
rydder opp slik at panelet faktisk reflekterer driftsstatusen.

## Done looks like
- Tomme tilstander vises som «Ingen data» / «–», ikke som «0%», slik at
  ingen synklogger ikke ser ut som «alt har feilet».
- «Systemstatus» reflekterer reelle systemfeil (feilrate på synk, alder på
  siste vellykkede synk), ikke størrelsen på svindelkøen. Køstørrelse vises
  som egen indikator.
- Ny KPI «Siste synk» viser hvor lenge siden siste vellykkede WooCommerce-
  synk kjørte (f.eks. «for 4 min siden», «for 2 t siden», «aldri»), med
  fargevarsel hvis det er mer enn en konfigurert terskel.
- KPI-er og seksjonsstatistikk filtreres på et tidsvindu (siste 24 t som
  default, med mulighet for 7 d / 30 d), slik at gamle rader ikke skjuler
  dagens tilstand.
- Konverteringspanelet bruker korrekte statuser: «Sendt» og «Ventende»
  vises som absolutte tall, og «Sendingsrate» regnes som
  fired / (fired + pending + failed) — ikke mot cancelled/expired/duplicate.
  Endepunktet kalles med eksplisitte statuser i stedet for å hente «alt» via
  et endepunkt som heter «pending».
- «Kritisk (≥31)» fjernes eller erstattes med et meningsfullt mål (f.eks.
  «Veldig høy risiko (≥60)») siden API-et allerede filtrerer på ≥31.
- «Holdt verdi» viser kr-sum kun for ordrer med kjent verdi, og indikerer
  separat hvor mange holdte ordrer som mangler verdi.
- Siste synk-rad viser faktisk `syncType` (eller «Ukjent») i stedet for å
  defaulte til «Webhook».
- Alle fire datakilder har auto-refresh (f.eks. hvert 30. sekund) og viser
  en tydelig feiltilstand hvis kallet feiler, i stedet for å falle tilbake
  til nuller.
- «Bildeoversikt»-seksjonen flyttes ut av Drift til en mer passende
  plassering under Innhold/AI (eller skjules her bak en lenke), slik at
  Drift kun handler om infrastruktur.

## Out of scope
- Endre selve WooCommerce-synkroniseringsmotoren eller svindel-scoring.
- Endre hvilke felt som lagres i `woo_sync_log`, `pending_conversions`
  eller `orders` (ingen schema-endringer).
- Bygge full historikk/grafer over tid — kun dagens KPI-er og tidsvindu-
  filter.
- Varsling på e-post/SMS når terskler brytes.

## Steps
1. Innfør et delt tidsvindu-valg (24 t / 7 d / 30 d) øverst i Drift-
   dashbordet og send det med til alle fire spørringer. Backend-endepunktene
   utvides med en `since`-parameter (eller filtrerer i `useMemo` på
   frontend hvis backend-endring er for stor — se note).
2. Skriv om KPI-stripen: «Systemstatus» bygger nå på reell feilrate og
   alder på siste vellykkede synk (ikke på svindelkø). Legg til ny KPI
   «Siste synk» med relativ tid. Behold «Ventende konv.» og «Svindel holdt»
   som separate indikatorer.
3. Rett opp tomme tilstander i `syncStats`, `conversionStats` og
   `fraudStats`: når det ikke finnes data, returnér `null`/«–» og rendre
   det tydelig i UI, i stedet for å vise 0%.
4. Bytt konverterings-spørringen fra «hent alt fra /pending» til
   eksplisitte kall (eller en parameter som returnerer en strukturert
   sammendrags-respons). Beregn sendingsrate kun mot
   fired+pending+failed, ikke cancelled/expired/duplicate.
5. Rydd opp i fraud-statistikken: fjern den meningsløse «Kritisk (≥31)»-
   beregningen, erstatt med «Veldig høy risiko (≥60)» eller tilsvarende.
   Skill «Holdt verdi» fra antall holdte ordrer uten kjent verdi.
6. Legg til `refetchInterval` på alle fire `useQuery`-kall, og rendre en
   tydelig feiltilstand når en spørring er i `error`-tilstand.
7. Rett siste synk-rad slik at `syncType` vises som faktisk verdi eller
   «Ukjent», ikke alltid «Webhook».
8. Flytt eller skjul «Bildeoversikt»-seksjonen fra Drift slik at panelet
   kun handler om infrastrukturdrift. Hvis den flyttes til Innhold, sørg
   for at den fortsatt er tilgjengelig der.

Note til steg 1: Hvis å legge til `since`-parameter på backend-
endepunktene blir mye, er det greit å filtrere på frontend i første
omgang — så lenge KPI-ene faktisk reflekterer det valgte tidsvinduet.

## Relevant files
- `client/src/components/admin/DriftDashboard.tsx`
- `client/src/components/admin/DriftTab.tsx`
- `client/src/components/admin/shared/MiniKPIStripe.tsx`
- `client/src/components/admin/shared/DashboardSection.tsx`
- `server/routes/intelligence.ts:99-115,257-280`
- `server/routes/content-articles.ts:1015-1040`
- `server/storage/orders.ts:396-490`
- `server/storage/types.ts:340-365`
