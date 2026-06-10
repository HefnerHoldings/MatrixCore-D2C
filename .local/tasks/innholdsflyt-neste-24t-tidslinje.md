# «Neste 24 timer»-tidslinje på Innholds-flyt

## What & Why
Innholds-eieren ser i dag bare hva som *har* skjedd (sist publisert,
review-kø, totaltall). Det er ingenting som forteller hva som *kommer* de
neste timene — eller hva som vil skje av seg selv hvis ingen gjør noe. Vi
legger til en horisontal **«Neste 24t»-tidslinje** under pulsbåndet som
viser planlagte publiseringer, AI-kø-leveranser, mangler (bilde/kilde)
og hva auto-fyll vil generere — slik at eieren kan gripe inn proaktivt.

## Done looks like
- Under topp-pulsbåndet vises en horisontal tidslinje fra «nå» til
  «+24t», delt i timer-grupper.
- På tidslinjen ligger:
  - Planlagte publiseringer (status `scheduled`) som blå prikker med tittel
    i tooltip.
  - AI-kø-leveranser med estimert ferdigtid.
  - Røde prikker for artikler som er planlagt men mangler hero-bilde,
    kilder eller faktasjekk.
  - Grå prikker for hva auto-fyll planlegger å generere (om aktivert).
- Klikk på en prikk åpner relevant artikkel/oppgave i drawer.
- En «foretrukket-handling»-knapp pr risiko-prikk: «Generer bilde nå»,
  «Tildel kilde-research», «Utsett 2t».
- Tidslinjen oppdateres live (samme SSE-kanal som pulsbåndet).
- Når det ikke skjer noe de neste 24 t, vises en proaktiv melding:
  «Stille de neste 24t — vil du fylle køen?» med ett-klikks auto-fyll-trigger.
- Fungerer i samme NerveShell-stil og bruker `ACCENTS.violet`.

## Out of scope
- Lengre tidshorisont enn 24 t (full publiseringsplan finnes i
  `Publiseringsplan.tsx`).
- Drag-and-drop for å re-planlegge på tidslinjen (kun klikk-til-drawer i
  første runde).
- Mobil-layout.

## Steps
1. **Aggregert «kommende»-rute** — Nytt endepunkt
   `/api/admin/content/upcoming?hours=24` som returnerer planlagte
   publiseringer, AI-kø ETA-er, manglende-vedlegg-flagg og auto-fyll-plan i
   ett kall, sortert på tidspunkt.
2. **Mangler-deteksjon** — Server-side sjekk per planlagt artikkel:
   hero-bilde, kilder, faktasjekk-status. Returneres som `risks: [...]` på
   hvert element.
3. **Timeline-komponent** — Ny `Next24Timeline`-komponent (samme fil som
   `PulseBand` eller separat) med time-akser, fargede prikker, hover-tooltip,
   klikk-handler.
4. **Live-oppdatering** — Wire opp samme SSE-kanal som pulsbåndet, slik at
   en ny `scheduled`-artikkel dukker opp uten reload.
5. **Innebygde handlinger** — Knapp pr risiko-prikk som kaller eksisterende
   endepunkter for hero-bilde-generering, kilde-tildeling og utsettelse.
6. **Tom-state CTA** — Når listen er tom, vis «Stille de neste 24t» med
   knapp som trigger auto-fyll-jobben (krever auto-fyll fra parallell-tasken).
7. **Verifisering** — Manuell røyk: planlegg artikkel uten bilde → se rød
   prikk; klikk «Generer bilde nå» → prikk skifter farge.

## Relevant files
- `client/src/pages/admin/_shell/InnholdsStudio.tsx`
- `client/src/pages/admin/_shell/Publiseringsplan.tsx`
- `server/routes/content.ts`
- `server/services/content-insights.ts`
- `shared/schema.ts`
