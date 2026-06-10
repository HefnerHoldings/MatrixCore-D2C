# Multi-Motor Generering & Quality Gate Engine

## What & Why
Bygg multi-motor genereringssystem som støtter flere bilde- og videomotorer (DALL-E, Flux, Ideogram, Stable Diffusion, Kling, Runway) med intelligent routing og en Quality Gate Engine som automatisk evaluerer kvalitet og trigger regenerering ved for lav score. Inkluderer Produktreferansesystem for konsistent produktgjengivelse.

## Done looks like
- Generation Router som støtter 4+ bildemotorer og 2+ videomotorer med konfigurbar preferanserekkefølge
- Motor-valg i admin UI (Kreativt Verksted og Kreativ Intelligens) — bruker velger foretrukket motor eller "auto"
- Quality Gate: AI evaluerer hvert generert bilde/video med score 0-100 på 6 kriterier (komposisjon, merkevaresamsvar, produktnøyaktighet, teknisk kvalitet, målgrupperelevans, budskapsamsvar)
- Terskel 70 = pass. Under → strukturert feedback → re-prompt → maks 3 forsøk → bytt motor
- Produktreferansesystem: kanoniske produktbilder (flaske-front, lokk, tablett, etikett) fra Galleri brukes som referanse ved generering
- Perspektiv-matching: AI verifiserer at produktet vises fra riktig vinkel
- Quality Gate-resultater synlige i admin med score-breakdown og eventuell regenereringshistorikk
- Motor-ytelsesstatistikk: hvilken motor har best pass-rate per innholdstype

## Out of scope
- Trening av egne modeller
- Midjourney-integrasjon (API ikke tilgjengelig enda)
- 3D-rendering av produkter

## Tasks

1. **Generation Router med motor-registry** — Abstraher bildegenereringskallet til et registry-mønster. Hver motor (gpt-image-1, flux-pro, ideogram-3, sd-3.5) implementerer et felles interface (generateImage(prompt, params) → ImageResult). Motor-config lagres i database med prioritet, kostnadsdata, og tilgjengelighetsstatus.

2. **Video-motor integrasjon** — Legg til Kling og Runway Gen-3/4 som videomotorer med samme registry-mønster. Støtt image-to-video og text-to-video modes.

3. **Quality Gate Engine** — Bygg evalueringsmotor som scorer generert innhold på 6 akser. Bruker Vision-modell (GPT-4o) til å analysere bildet mot prompt, brandbook-regler og produktreferanser. Returnerer score + strukturert feedback-JSON.

4. **Regenereringsloop** — Når Quality Gate gir score <70: (a) parse feedback til forbedret prompt, (b) regenerer med samme motor, (c) maks 3 forsøk, (d) bytt motor og prøv igjen. Logg alle forsøk med score-historikk.

5. **Produktreferansesystem** — Marker spesifikke Galleri-assets som "kanoniske referanser" per vinkel (front, side, detalj, tablett). Ved generering: inkluder referansebilde i prompt-kontekst. Quality Gate verifiserer produktlikhet.

6. **Admin UI — Motor-valg og Quality Gate-dashboard** — I Kreativt Verksted: dropdown for motorvalg (auto/manuell). Quality Gate-score synlig på genererte assets med breakdown. Motor-statistikk-panel med pass-rate per motor per innholdstype.

## Relevant files
- `server/creative-studio.ts`
- `server/engines/visual-engine.ts`
- `server/engines/model-router.ts`
- `server/engines/orchestrator.ts`
- `shared/schema/intelligence.ts`
- `client/src/components/admin/KreativIntelligensTab.tsx`
- `client/src/components/admin/KreativtVerkstedTab.tsx`
