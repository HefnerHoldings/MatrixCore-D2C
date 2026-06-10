# Kampanjepakkegenerator — One-click Creative Pack

## What & Why
I dag må admin manuelt gjenta annonsestudio-wizarden for hver plattform og hvert format. Det finnes ingen måte å gå fra én kampanjebrief til en komplett pakke med tekst, bilder og videoer for alle plattformer. En kampanjepakkegenerator lar admin lage én brief og få ut alt — klar til å lime inn og bruke i Facebook, VG, Google og TikTok.

## Done looks like
- Ny "Kampanjepakke"-knapp i KampanjerDashboard som åpner en forenklet brief-dialog
- Brief-input: produktfokus, målgruppe, kampanjemål, sesong/situasjon
- Systemet genererer automatisk i én operasjon:
  - 3 AI-vinkler med ferdig kopitekst for alle valgte plattformer (VG Native, Facebook, Instagram, Google, TikTok)
  - 1 hovedbilde generert med AI i alle 5 eksportformater (1:1, 9:16, 16:9, 1200×627, 1200×628)
  - 1 Ken Burns-video (15s) fra hovedbildet i 9:16 (Stories/TikTok) og 1:1 (Feed) med headline+CTA overlay
- Alt lagres i en "pakke" med oversiktlig visning per plattform
- Nedlastbar pakke: alle bilder og videoer organisert per plattform, med kopitekst i tekstfil
- Kopitekst kan kopieres til utklippstavle per plattform direkte fra UI
- UTM-lenker og tracking-piksler genereres automatisk for hver variant
- Pakken kan lagres til en eksisterende kampanje eller opprette en ny

## Out of scope
- Direktepublisering til Facebook/Google API (fremtidig arbeid)
- Avansert videoredigering (bruk eksisterende studio for det)
- AI-generert bildevariasjon (flere ulike bilder per pakke — kan utvides senere)

## Tasks
1. **Backend kampanjepakke-tjeneste** — Ny service som orkestrerer hele pakkegenereringen: tar inn brief, kaller generateAdAngles + generateAdCopy for alle valgte plattformer, kaller generateAdImage + exportAllFormats for bildene, kaller renderKenBurnsVideo for video i to formater. Returnerer komplett pakke-objekt med alle assets.

2. **API-endepunkter** — POST for å starte pakkegenerering (returnerer jobb-ID), GET for å sjekke status (generering tar tid), GET for å hente ferdig pakke med alle assets og metadata.

3. **Video i pakkegenerering** — Koble eksisterende renderKenBurnsVideo til pakke-flyten. Generer 9:16 og 1:1 video med hook-tekst og CTA fra den beste vinkelen. Lagre video til object storage og inkluder URL i pakken.

4. **Nedlastbar asset-pakke** — Zip-generering med alle bilder og videoer organisert i mapper per plattform (facebook/, vg/, google/, tiktok/). Inkluder en copy-sheet.txt med all kopitekst, UTM-lenker og tracking-koder. Endpoint for å laste ned zip.

5. **Frontend kampanjepakke-UI** — Ny seksjon i KampanjerDashboard med brief-skjema, fremdriftsindikator under generering, og pakke-oversikt med per-plattform visning. Kopier-knapper for tekst, forhåndsvisning av bilder/video, nedlastknapp for hele pakken. Mulighet til å lagre til kampanje.

## Relevant files
- `server/services/ads-creative-service.ts`
- `server/anthropic/ad-generation.ts`
- `server/creative-studio.ts`
- `server/video/renderer.ts`
- `server/routes/ads.ts`
- `server/routes/studio.ts`
- `client/src/components/admin/KampanjerDashboard.tsx`
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `client/src/components/admin/AdCreativeStudioTab-preview.tsx`
