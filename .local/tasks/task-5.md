---
title: Generer 5 hero-videoer for magasinsiden
---
# Generate Blog Magazine Hero Videos

## What & Why
The magazine page (blogg.tsx) has a cinematic crossfading video header that cycles through 5 background videos. The current placeholder videos are tiny and low quality. Generate 5 new AI videos that match the Ditt Produkt brand aesthetic — luxury beauty, natural glow, golden tones, skincare ritual vibes.

## Done looks like
- 5 new MP4 video files in `attached_assets/generated_videos/` replacing the existing placeholders
- Each video is 16:9 landscape, suitable as a full-bleed hero background
- Videos match the beauty/natural beauty/golden glow style of the Ditt Produkt brand
- The crossfading hero header on `/blogg` plays the new videos seamlessly

## Out of scope
- Changes to the video player code in blogg.tsx (already working)
- Other pages or video assets

## Tasks
1. **Generate `blog_hero_golden_skin.mp4`** — Close-up beauty shot of radiant, sun-kissed golden skin with warm backlighting and soft bokeh, luxury skincare aesthetic.
2. **Generate `blog_hero_skincare_ritual.mp4`** — Elegant skincare ritual scene with golden-toned products, soft natural light, slow graceful movements.
3. **Generate `blog_hero_golden_hour_beach.mp4`** — Golden hour beach scene with warm sunlight on sand and water, dreamy natural beauty atmosphere.
4. **Generate `blog_hero_natural_ingredients.mp4`** — Beautiful arrangement of natural beauty ingredients (carrots, citrus, botanicals) with warm golden lighting.
5. **Generate `blog_hero_confident_glow.mp4`** — Confident person with healthy glowing skin in soft golden light, natural beauty close-up.

## Relevant files
- `client/src/pages/blogg.tsx:1-110`
- `attached_assets/generated_videos/blog_hero_golden_skin.mp4`
- `attached_assets/generated_videos/blog_hero_skincare_ritual.mp4`
- `attached_assets/generated_videos/blog_hero_golden_hour_beach.mp4`
- `attached_assets/generated_videos/blog_hero_natural_ingredients.mp4`
- `attached_assets/generated_videos/blog_hero_confident_glow.mp4`