# Komplett Anmeldelses- og Videoomtale-flyt

## What & Why
Utvid kundeanmeldelsessystemet med en dedikert video-produktomtale-side, oppdatert anmeldelsesskjema, intervju-interesse, oppdaterte e-postmaler, og vilkår for anmeldelser. Referansedesign fra virena.no (se vedlagte skjermbilder). Alt tilpasses Ditt Produkt (single-product) med dark/gold-estetikk.

Referanse-URL-er fra eksisterende Virena-nettbutikk:
- https://virena.no/produktomtale-video/
- https://virena.no/vilkar-kundeanmeldelser-produktomtaler/

## Done looks like

### Erfaringer-siden — Oppdatert anmeldelsesskjema
- Produktbilde av Ditt Produkt vises øverst i skjemaet med produktnavn
- Tekst: "La oss vite hva du syns om produktet" og takkmelding som på virena.no-referansen
- Tekst som forklarer at dette er en produktanmeldelse, og at irrelevante tilbakemeldinger (levering, kundeservice) vil bli fjernet
- Scoring-dimensjoner (1-5 stjerner): Generell Opplevelse, Gyllen Glød, Hudkvalitet, Enkel å bruke, Verdi for pengene (beholder eksisterende dimensjoner men legger til "Generell Opplevelse" som egen)
- Anmeldelsestittel og fritekst
- Bilde-/videoupload
- "Vil du anbefale?" med tre emoji-ansikter (glad = ja, nøytral = kanskje, sur = nei) istedenfor dagens ja/nei-knapper
- Lenke til "Se vilkår for produktanmeldelser"
- 100 kr rabattkode-info: "Vi gir deg en rabattkode på kr 100,- som du kan benytte ved neste bestilling, uavhengig av innholdet i din produktanmeldelse"
- Begrensning: Én anmeldelse per ordre (eksisterende token-system håndterer dette)
- Etter innsending (takk-steg):
  - Spørsmål: "Vil du også lage en videoanmeldelse? Motta gavekort på kr 500,-!" med lenke til `/videoomtale`
  - Spørsmål om intervjuinteresse med kontaktfelt (telefon og foretrukket tidspunkt)

### Video Produktomtale-side (`/videoomtale`)
- Ny offentlig side med dark/gold Ditt Produkt-design
- Hero-seksjon: "Del dine resultater og ærlige mening om våre produkter — Motta gave på kr 500,-!"
- "Del din erfaring — Hjelp andre å finne riktig hudpleie"-seksjon med forklarende tekst
- "Hva skal videoen inneholde?"-seksjon med forslag: hudtype, hudproblemer, hvordan produktet har hjulpet, opplevelse, resultater, tips og triks
- Retningslinjer med ikoner/kort:
  - Dimensjon: Story (9:16), filtype .mov eller .mp4
  - Lys og setting: Flatterende lys, nøytral bakgrunn
  - Videokvalitet: Bruk kun kameraappen
  - Ingen musikk (musikkrettigheter)
- Info om gavekort: "Hvis vi godkjenner din video, vil du motta en epost med gavekort på kr 500,- som du kan bruke på hele varesortimentet hos Ditt Selskap og Virena"
- Info om at videoene brukes på nettsider, sosiale medier og markedsføring
- Info: "Om du har flere videoer du ønsker å lage, kan du lage flere. Du vil få et gavekort på 500 kr per godkjente video"
- Skjema med feltene: Fornavn*, Etternavn*, Mobilnummer*, Fødselsdato*, E-postadresse*, Link til sosiale medier (valgfritt), Video-opplasting (drag & drop)
- Avkrysning: "Jeg er over 18 år, og har lest og godtatt vilkår for produktomtale-video" (med lenke til vilkår)
- Spørsmål om intervjuinteresse med kontaktfelt
- Seksjon nederst: Godkjente video-produktomtaler ("Våre kunders resultater og vurderinger")
- Takk-side etter innsending med info om at videoen vil bli vurdert

### Vilkår-side (`/vilkar-produktomtaler`)
- Ny offentlig side (eller modal) med vilkårstekst for både tekst- og video-anmeldelser
- Innhold fra vedlagte vilkår-dokument:
  - Vilkår kundeanmeldelser/produktomtaler: Virena AS rett til bruk, vurdering før publisering, fjerning av upassende innhold
  - Vilkår produktomtale-video: Rett til vurdering/redigering, kvalitetskrav, kompensasjon (gavekort 500 kr), bruksrettigheter, fjerningsrett

### E-poster
- **Ordrebekreftelse** (`sendOrderPendingEmail`): Legg til avsnitt: "Vi setter stor pris på tilbakemeldinger! Etter at du har prøvd produktet, kan du dele din erfaring og motta en rabattkode på 100 kr"
- **Anmeldelsesforespørsel** (20 dager etter bestilling): Oppdater til å nevne både tekstanmeldelse (100 kr rabattkode) og videoanmeldelse (500 kr gavekort hos Ditt Selskap/Virena), med lenker til begge sidene
- **Ny: Video godkjent-e-post**: Sendes automatisk når admin godkjenner en videoanmeldelse — inneholder gavekort på 500 kr som kan brukes på vitapura.com og virena.no

### Schema & Backend
- Legg til `interviewInterest` (boolean), `interviewPhone` (tekst), `interviewPreferredTime` (tekst) på `productReviews`-tabellen
- Legg til `interviewInterest`, `interviewPhone`, `interviewPreferredTime` på `videoReviews`-tabellen
- Oppdater `villeAnbefalt` til å støtte tre verdier (positiv/nøytral/negativ) istedenfor boolean
- Oppdater `videoReviewSchema` validering til å inkludere alle feltene (fornavn, etternavn, mobil, fødselsdato, e-post, sosiale medier, vilkårs-aksept, aldersbekreftelse, intervju-felt)
- Video-opplasting via Object Storage (støtte for .mov og .mp4, opp til rimelig filstørrelse)
- Automatisk e-postutsending ved admin-godkjenning av video

## Out of scope
- Kundekontosystem / innlogging (beholder e-post + ordrenummer-verifisering via token-link)
- Multi-produkt støtte (kun Ditt Produkt)
- Automatisk videoredigering eller -komprimering
- Endring av eksisterende admin-modererings-UI for anmeldelser/videoer
- Integrasjon med WooCommerce reviews

## Tasks
1. **Schema-utvidelse** — Legg til intervju-felt på `productReviews` og `videoReviews`. Oppdater `villeAnbefalt` til tre-verdi-system. Oppdater `videoReviewSchema` validering med alle nye felt. Kjør db:push.
2. **Video-opplasting backend** — Utvid upload-endepunktet til å støtte .mov og .mp4 med større filstørrelsesgrense egnet for videoer. Bruk Object Storage.
3. **Oppdater `/erfaringer`-skjemaet** — Legg til Ditt Produkt produktbilde, oppdater tekster (takkmelding, forklaringstekst som på virena.no), emoji-anbefaling (glad/nøytral/sur), vilkår-lenke, 100 kr rabattkode-info. Etter innsending: video-spørsmål med lenke til `/videoomtale` og intervjuinteresse-felt.
4. **Ny `/videoomtale`-side** — Komplett offentlig side med hero, retningslinjer-kort, innsendingsskjema (alle felt), vilkårs-checkbox, intervju-spørsmål, og godkjente video-omtaler. Dark/gold Ditt Produkt-estetikk.
5. **Vilkår-innhold** — Ny side eller modal med vilkårstekst for tekst- og video-anmeldelser fra vedlagte dokument. Lenket fra begge skjemaene.
6. **E-postmaler** — Oppdater ordrebekreftelse med anmeldelses-info. Oppdater 20-dagers forespørsel med video-info og lenker. Ny godkjennings-e-post for videoer med gavekort (brukbar på vitapura.com/virena.no). Koble til admin-approve-endepunktet.
7. **Routing og SEO** — Registrer `/videoomtale` og `/vilkar-produktomtaler` i App.tsx, darkHeroPages, og sitemap.

## Relevant files
- `client/src/pages/erfaringer.tsx`
- `shared/schema/system.ts:94-169`
- `server/routes/reviews.ts`
- `server/routes/shared.ts:234-243`
- `server/email.ts:97-131,365-453`
- `server/scheduler/ecommerce-jobs.ts`
- `client/src/App.tsx`
- `server/sitemap.ts`
- `client/src/pages/vilkar.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/review-wizard-variants/PremiumStepped.tsx`
- `attached_assets/image_1776121324706.png`
- `attached_assets/image_1776121351215.png`
- `attached_assets/Pasted-Vilk-r-kundeanmeldelser-produktomtaler-Ved-skrive-en-ku_1776120697228.txt`
- `attached_assets/Pasted--Video-Produktomtale-V-re-kunders-resultater-og-vurderi_1776120715272.txt`
