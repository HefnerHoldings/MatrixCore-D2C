# Kreativt Verksted — Videogenerering og -redigering

## What & Why
Bygge videofunksjonalitet for Kreativt Verksted: AI-videogenerering fra ferdige komposittbilder, videosammensetning, tekst-overlay med animasjoner, og klipping. Video er viktig for TikTok, Meta Reels/Stories og Snapchat-annonser. Systemet bruker Remotion (React-basert videoproduksjon) for programmatisk videosammensetning og ffmpeg for koding/klipping.

## Done looks like
- **AI-videogenerering:** Tar et ferdig harmonisert produktbilde og animerer det til en 4-8 sekunder video — bakgrunnen beveger seg forsiktig mens produktet forblir i fokus. Bruker OpenAI API direkte.
- **Videosammensetning med Remotion:** React-komponenter som definerer videoscener — intro med produktbilde, midtseksjon med tekst-overlay, outro med CTA. Rendres til MP4 server-side.
- **Tekst-overlay med animasjoner:** Headline, hook-tekst og CTA kan legges over video med fade-in, slide-up, typing-effekt. Fonter og farger følger Ditt Produkt-merkevaren.
- **Klipping og sammenslåing:** Trim videoklipp, sett sammen flere klipp i sekvens med overganger (fade, slide).
- **Alle plattformformater:** 9:16 (TikTok/Stories/Snapchat/Reels), 16:9 (VG/Google/YouTube), 1:1 (Meta Feed)
- **Resultater lagres som creative_assets** med type="video" og kobles til prosjektet

## Out of scope
- Avansert tidslinje-editor i nettleser (det er en mal-basert tilnærming, ikke en full NLE)
- Lydspor/musikk (kan legges til i fase 2)
- Videolengder over 15 sekunder

## Tasks
1. **Installer Remotion og ffmpeg** — Legg til `remotion`, `@remotion/renderer`, `@remotion/cli` og `ffmpeg-static` som avhengigheter. Sett opp en Remotion-komposisjon for annonsevideo med konfigurerbare props (bilder, tekster, animasjoner, varighet, format).

2. **Videomaler (Remotion-komponenter)** — Lag 3 maler: (a) "ProductHero" — produktbilde med subtil zoom/pan + tekst-overlay, (b) "StoryAd" — fullskjerm bilde med animert tekst-sekvens (hook → budskap → CTA), (c) "SplitScreen" — to scener side om side eller i sekvens med overgang. Alle støtter 9:16, 16:9 og 1:1.

3. **Server-side rendering** — POST `/api/admin/studio/render-video` som tar mal-ID, bilder, tekster, format og varighet. Bruker Remotion renderer til å produsere MP4 server-side. Lagrer i Object Storage og oppretter creative_asset.

4. **AI-videogenerering fra bilde** — POST `/api/admin/studio/generate-video` som tar et ferdig komposittbilde og animerer det via OpenAI sin API (eller image-to-video funksjonalitet). Fallback: bruk Remotion med Ken Burns-effekt (subtil zoom/pan) på stillbildet for å skape bevegelse.

5. **Klipping og sammenslåing** — POST `/api/admin/studio/trim-video` og POST `/api/admin/studio/merge-videos` som bruker ffmpeg-static for å klippe og sette sammen videoer. Støtter fade-overganger mellom klipp.

## Relevant files
- `server/routes/ads.ts`
- `server/replit_integrations/object_storage/objectStorage.ts`
- `shared/schema.ts:1784-1890`
