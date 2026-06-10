# Kreativt Verksted — Frontend og 5-Stegs Workflow

## What & Why
Bygge frontend-grensesnittet for Kreativt Verksted som et 5-stegs wizard i admin-panelet. Dette erstatter det eksisterende Annonsestudio ("Annonsestudio"-fanen i Markedsføring-seksjonen) med et mer komplett produksjonsverktøy. Frontenden orkestrerer hele flyten fra brief til ferdige, redigerte annonser.

## Done looks like
- **Ny "Kreativt Verksted"-fane** i Markedsføring-seksjonen erstatter "Annonsestudio"
- **Steg 1 — Brief:** Skjema med kampanjenavn, målgruppe, budskap, plattformvalg (flervalg: Meta, VG, Google, Snapchat, TikTok), medietype (bilder/video/begge), antall varianter (1-4), tone-velger. AI-forhåndsfylling basert på eksisterende kampanjedata.
- **Steg 2 — Vinkler:** Viser 3-7 AI-genererte vinkler som kort med hook, beskrivelse og plattformanbefaling. Brukeren velger 1-4 vinkler (én per variant). Kan regenerere.
- **Steg 3 — Innhold:** For hver vinkling vises generert tekst per plattform med tegngrense-indikatorer (grønn=ok, rød=for lang). Brukeren kan redigere tekst inline. Visuell retning velges: scene-beskrivelse, bildestil, produktvinkel.
- **Steg 4 — Produksjon:** Viser fremdriftsindikator mens AI genererer bilder og/eller video. Per variant vises: scene-bilde → kompositt → harmonisert resultat. Video-maler kan forhåndsvises. "Rediger"-knapp åpner bildeditoren (fra oppgave om bilderedigering).
- **Steg 5 — Review:** Side-ved-side sammenligning av alle varianter. Plattform-mockups viser hvordan annonsen ser ut på Facebook, VG, TikTok osv. Per variant: godkjenn, avvis, eller regenerér. "Lagre til kampanje"-knapp kobler til eksisterende kampanje eller oppretter ny. "Last ned alle"-knapp for ZIP-eksport.
- **Responsivt design** — fungerer på desktop og nettbrett
- **Admin-designregler:** Flat design, stone-palett, ingen rounded-xl/2xl, ingen blå aksenter

## Out of scope
- Backend-API-er (dekkes av andre oppgaver)
- Bilderedigerings-modal (egen oppgave)
- Video-rendring (egen oppgave)

## Tasks
1. **Erstatt Annonsestudio med Kreativt Verksted** — Bytt ut AdCreativeStudioTab-referansen i Markedsføring-seksjonen med ny KreativtVerkstedTab-komponent. Behold gammel kode tilgjengelig som referanse. Oppdater navigasjons-mapping.

2. **Brief-steg UI** — Skjema med alle brief-felter, plattformvelger med ikoner per plattform, slider for antall varianter (1-4), tone-velger som segmentert kontroll. POST til `/api/admin/studio/brief` ved "Neste".

3. **Vinkling-steg UI** — Hent vinkler fra API, vis som kort-grid. Hvert kort viser hook, kort beskrivelse, emoji-ikon og anbefalte plattformer. Flervalg av vinkler (maks = antall varianter fra brief). "Regenerér"-knapp.

4. **Innhold-steg UI** — Tabs per variant. Innenfor hver variant: tabs per plattform. Viser tekst-felter med sanntids tegnteller og farge-indikator. Inline redigering. Visuell retning-seksjon: dropdown for bildestil, fritekst for scene-beskrivelse, produktvinkel-velger.

5. **Produksjon-steg UI** — Fremdriftslinje per variant/asset. Viser bilde-pipeline visuelt: scene → kompositt → harmonisert (3 thumbnails i rekkefølge). For video: vis mal-preview og status. "Rediger"-knapp per bilde som trigger onEdit-callback (bilderedigering fra annen oppgave). Regenerér-knapp per asset.

6. **Review-steg UI** — Variant-sammenligning i grid (2-4 kolonner). Plattform-mockup-velger: vis hvordan annonsen ser ut i Facebook Feed, VG.no, TikTok Feed, Instagram Stories osv (gjenbruk og utvid eksisterende CSS-mockups fra AdCreativeStudioTab). Godkjenn/avvis per variant. "Lagre til kampanje"-dialog med kampanjevalg. ZIP-eksport via `/api/admin/studio/export-zip`.

## Relevant files
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `client/src/pages/admin/index.tsx`
- `client/src/components/admin/MarkedsforingSeksjon.tsx`
- `client/src/components/admin/KampanjerTab.tsx`
