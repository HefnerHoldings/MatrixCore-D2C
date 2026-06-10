# Integrasjonstesting og ende-til-ende-verifisering

## What & Why
Etter at backend og frontend er stabilisert, gjennomføre en komplett verifisering av at hele løsningen henger sammen. Kontrollere at frontend, backend, database, API-er og UI faktisk snakker riktig. Finne og fikse steder der data sendes feil, felter ikke matcher, responser håndteres feil, eller funksjoner finnes i kode men ikke er koblet i grensesnittet.

### Hva som verifiseres
- **Dataflyt**: At data fra database → storage → route → frontend matcher på alle felter og typer
- **Routing**: At alle admin-underseksjoner, partnersider og offentlige sider faktisk laster
- **API-kontrakter**: At frontend sender riktig format og backend returnerer riktig format
- **Autentisering**: At alle beskyttede ruter faktisk krever auth, og at roller håndheves
- **AI-flyter**: At Orb AI, artikkelgenerering, innholdsanalyse og kampanje-AI faktisk fungerer ende-til-ende
- **Integrasjoner**: At WooCommerce-synk, Google Ads, GSC og andre tredjeparter håndterer feil gracefully
- **Edge cases**: Tomme datasett, ugyldig input, nettverksfeil, manglende relasjoner
- **Brukeropplevelse**: At ingen døde flater, brutte knapper eller forvirrende oppførsel eksisterer
- **Konsollrenhet**: Fjerne alle console warnings og errors
- **Død kode**: Fjerne ubrukte imports, ubrukte komponenter, ubrukte ruter

### Testing-strategi
- Kjør appen og naviger gjennom alle admin-seksjoner
- Verifiser alle CRUD-operasjoner fungerer
- Test partner-portalen (login, navigasjon, rapporter)
- Test offentlige sider (landing, artikler, bestilling)
- Sjekk at alle scheduler-jobber kjører uten feil
- Verifiser at feilhåndtering faktisk viser riktige meldinger

## Done looks like
- Null runtime-feil i server-logger
- Null console errors i nettleseren
- Alle admin-seksjoner laster og fungerer
- Alle CRUD-operasjoner virker ende-til-ende
- Partner-portal fungerer med login og rapporter
- Offentlige sider fungerer korrekt
- Ingen død kode eller ubrukte filer
- Dokumentert liste over kjente begrensninger

## Out of scope
- Ny funksjonalitet
- Ytelsesoptimalisering (annet enn åpenbare flaskehalser)
- Redesign

## Tasks
1. **Rute- og navigasjonsverifisering** — Gå gjennom alle admin-seksjoner, partnersider og offentlige sider. Fiks brutte ruter og manglende koblinger.

2. **API-kontraktverifisering** — Verifiser at frontend/backend API-kontrakter matcher. Fiks felter som sendes/mottas feil.

3. **Fjern død kode** — Identifiser og fjern ubrukte imports, komponenter, ruter, scheduler-jobber og hjelpefunksjoner. Rydd i docs/matrixcore-package.

4. **Konsoll- og runtime-feilretting** — Fiks alle gjenværende console warnings, TypeScript runtime-feil, og React-advarsler.

5. **Edge case-håndtering** — Sikre at tomme datasett, manglende relasjoner, og ugyldig input håndteres gracefully med forståelige feilmeldinger.

## Relevant files
- `server/routes.ts`
- `client/src/App.tsx`
- `client/src/pages/admin/index.tsx`
- `client/src/pages/PartnerDashboard.tsx`
- `client/src/pages/partner/PartnerPortal.tsx`
- `server/scheduler/index.ts`
