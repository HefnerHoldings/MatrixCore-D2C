# Video integrert i Annonsestudio-wizarden

## What & Why
Annonsestudioets 4-stegs wizard (Vinkler → Kopi → Grafikk → Preview) støtter kun bilder. Videosystemet (Ken Burns, Remotion-templates) finnes allerede men er helt frakoblet fra annonsestudioet. Brukere som vil ha videoannonser for Stories, Reels eller TikTok må bruke et separat Studio-verktøy. Ved å integrere video som et naturlig valg i Step 3 og vise videopreview i Step 4, reduseres manuelt arbeid betydelig.

## Done looks like
- Step 3 (Grafikk) utvides med en "Bilde / Video"-toggle
- Når video velges:
  - Bruker det valgte/genererte bildet som base
  - Velg template: Ken Burns (zoom), Story Ad (sekvensiell tekst), Product Hero
  - Hook-tekst og CTA fra Step 2 legges automatisk på som overlay
  - Format: 9:16 (Stories/TikTok), 1:1 (Feed), 16:9 (YouTube/Web)
  - Varighet: 6s, 10s, 15s
  - Genererer video i bakgrunnen med statusindikator
- Step 4 (Preview) viser videopreview med avspiller i plattform-mockup
- Lagre video-variant til kampanje på samme måte som bilder (med tracking-URL)
- Video lagres til object storage med URL i ad_creative_variants

## Out of scope
- AI text-to-video (Kling/Runway — krever separate API-nøkler, kan legges til senere)
- Avansert videoredigering (trimming, merging — bruk eksisterende Studio)
- Lydspor/musikk

## Tasks
1. **Backend video-generering fra studio** — Ny endpoint som tar bilde-URL, tekst-overlay (hook, headline, CTA), template-valg, format og varighet. Orkestrerer eksisterende renderKenBurnsVideo eller Remotion-template. Lagrer resultat til object storage. Returnerer video-URL og metadata.

2. **Step 3 video-valg** — Legg til bilde/video-toggle i AdCreativeStudioTab-steps.tsx. Når video er valgt, vis template-velger, format-velger (9:16, 1:1, 16:9), varighet-slider. Bruker headline og CTA fra Step 2 som overlay-tekst. Trigger bakgrunnsgenerering og vis fremdrift.

3. **Step 4 video-preview** — Utvid AdCreativeStudioTab-preview.tsx med videospiller i plattform-mockups (TikTok, Instagram Stories, Facebook Feed). Vis videoen i riktig aspect ratio med plattform-ramme rundt.

4. **Lagring av video-variant** — Utvid saveToCampaign-flyten til å lagre video-URL i ad_creative_variants. Legg til adFormat-markering for video-varianter slik at de skilles fra bilder i kampanjeoversikten.

## Relevant files
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `client/src/components/admin/AdCreativeStudioTab-steps.tsx`
- `client/src/components/admin/AdCreativeStudioTab-preview.tsx`
- `client/src/components/admin/AdCreativeStudioTab-types.ts`
- `server/video/renderer.ts`
- `server/video/compositions/index.ts`
- `server/routes/studio.ts`
- `server/routes/ads.ts`
- `server/services/ads-creative-service.ts`
