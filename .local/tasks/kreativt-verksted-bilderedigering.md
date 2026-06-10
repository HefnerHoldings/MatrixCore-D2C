# Kreativt Verksted — Bilderedigering i nettleser

## What & Why
Integrere et fullverdig bilderedigeringsverktøy direkte i admin-panelet slik at brukeren kan finjustere AI-genererte bilder uten å forlate MatrixCORE. Bruker Filerobot Image Editor (MIT, React-kompatibel) som grunnlag, utvidet med AI-funksjoner (bakgrunnsfjerning, kvalitetsøkning, harmonisering) via egne API-kall til OpenAI.

## Done looks like
- **Innebygd bildeeditor** som åpnes fra Kreativt Verksted eller Mediebiblioteket
- **Standardverktøy:** Beskjæring med forhåndsdefinerte annonseformater (1:1, 9:16, 16:9, 1200×627), skalering, rotering, speiling
- **Finjustering:** Lysstyrke, kontrast, metning, eksponering, varme, uskarphet
- **Filtre:** Ferdige visuelle stiler tilpasset Ditt Produkt-merkevaren (gyllen, varm, kjølig, dramatisk)
- **Tekst-overlay:** Legg til tekst med fontvalg (Playfair Display, sans-serif), størrelse, farge, posisjon, og opacity
- **Tegne-verktøy:** Piler, rektangler, sirkler for annotering
- **AI-knapper integrert i editoren:**
  - "Fjern bakgrunn" → kaller server-endepunkt som bruker sharp/OpenAI
  - "Øk kvalitet" → kaller gpt-image-1 for AI-oppskalering/forbedring
  - "AI Harmoniser" → sender bildet til harmoniserings-endepunktet
- **Eksport:** Lagre redigert bilde tilbake til Object Storage, oppdaterer creative_asset
- **Formater-eksport:** Ett klikk for å eksportere samme bilde i alle plattformformater

## Out of scope
- Videoredigering (egen oppgave)
- Lagbasert redigering som Photoshop (dette er enkelt redigeringsverktøy, ikke en fullverdig grafisk editor)

## Tasks
1. **Installer Filerobot Image Editor** — Legg til `react-filerobot-image-editor` som avhengighet. Opprett en ImageEditorModal-komponent som wrapprer editoren med Ditt Produkt-tema (mørk bakgrunn, stone-farger i UI).

2. **Egendefinerte beskjæringsformater** — Konfigurer forhåndsdefinerte crop-presets for alle annonseplattformer: Meta Feed (1:1), Stories/TikTok (9:16), VG Native (1200:627), Google Display (1200:628). Vis plattformnavn ved siden av hvert format.

3. **Ditt Produkt filterpakke** — Opprett egendefinerte filtre tilpasset merkevaren: "Gylden" (varm, gull-tone), "Soloppgang" (varm eksponering), "Nordisk" (kjølig, klar), "Dramatisk" (høy kontrast, mørk), "Natural" (minimal justering). Implementer som Filerobot-filter.

4. **AI-verktøyknapper** — Legg til egendefinerte knapper i Filerobot-toolbaren: "Fjern bakgrunn" (kaller POST `/api/admin/studio/remove-background`), "Øk kvalitet" (kaller POST `/api/admin/studio/upscale` som bruker gpt-image-1 edit), "Harmoniser" (kaller eksisterende harmoniserings-endepunkt). Vis lasting-indikator mens AI jobber, erstatt bilde i editoren med resultatet.

5. **Lagre og eksportér** — Ved lagring: POST til `/api/admin/studio/save-edited-image` som lagrer det redigerte bildet i Object Storage og oppdaterer creative_asset. "Eksportér alle formater"-knapp som automatisk beskjærer og skalerer til alle valgte plattformformater.

## Relevant files
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `server/routes/ads.ts`
- `server/image-pipeline.ts`
- `server/replit_integrations/object_storage/objectStorage.ts`
