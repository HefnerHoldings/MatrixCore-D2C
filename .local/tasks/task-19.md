---
title: VGArtikelPage — 4 design-varianter på canvas (Science / Influencer / Visual / Quiz)
---
# VGArtikelPage — 4 Design Exploration Varianter

## Designbrief

### Komponentanalyse
**Komponent**: `client/src/pages/landing/VGArtikelPage.tsx` — `/lp/vg-artikel`
**Funksjon**: Native annonseside for Ditt Produkt kosttilskudd. Formgitt som et magasinartikkel ("Beauty Within — The Magazine") for å bygge tillit og utdanne seeren før konvertering til kjøp.

**Innholdsmodell (nåværende)**:
1. Sticky magasinhode — "Beauty Within / The Magazine"
2. Annonsørinnhold-label
3. Byline (bilde av produkt + "Ditt Produkt / betakaroten.plus")
4. Artikkeloverskrift (A/B-testet)
5. Ingressavsnitt
6. Hero-bilde med bildetekst
7. Vitenskapsseksjon: melanin, tyrosinase, kobber
8. Betakaroten-forklaring med 4 stat-kort
9. Testimonial 1 (Marianne — soleksem)
10. CTA-boks (top)
11. Seksjon: Problemet med vanlige produkter
12. Seksjon: Hva gjør Ditt Produkt annerledes (6 ingredienser)
13. CTA-boks (mid)
14. Testimonial 2 (Lene — influencer)
15. Mørk tidslinje (uke 1-2-3-4-5-6-7-8)
16. "Passer Ditt Produkt for deg?" (grid)
17. Orderskjema (OrderSection, id="order")
18. Footer + sticky mobil-CTA

**Interaksjonsmodell**: Passiv scroll-lesing. CTA-knapper scroller til `id="order"`.

### Bundne krav (kan ikke endres)
- "Annonsørinnhold" synlig — norsk reklameloven krever det
- Ditt Produkt produkt og betakaroten.plus merkevare
- Orderskjema (OrderSection) tilgjengelig og scrollbar til
- Faktabaserte produktklaims

### Myke antakelser (kan revideres)
- Magasinformat (kunne vært noe annet)
- Lang scrolleartikkel (kunne vært kortere, interaktiv, visuell)
- Vitenskapsdelen kommer etter byline og ingress
- Nøytral, redaksjonell tone
- Passive scroll uten interaksjon

### Frihetsdimensjoner
- **Struktur**: Hvilken rekkefølge og organisering av innhold
- **Konsept**: Hva slags "type" side det er (magasin vs. vitenskaplig vs. sosial vs. personlig)
- **Innholdshierarki**: Hva som foregrunnstilles (vitenskap vs. personlig historie vs. produktfakta)
- **Interaksjonsmodell**: Passiv scroll vs. quiz vs. bildereise

### Valgte variasjonsakser
**Primær**: Konseptuell (hva slags type side er dette?)
**Sekundær**: Strukturell (hvordan er innholdet organisert og sekvensiert?)

---

## 4 Design Hypoteser

---

### Variant A: "The Science Report" — Vitenskaplig autoritet
**Design-hypotese**: *Tillit bygges gjennom vitenskaplig stringens, ikke journalistisk fortelling.*

**Konsept**: Siden fremstår ikke som et magasin, men som en kortversjon av en helserapport — tenk Helsenorge, Legemiddelverket, eller en fagartikkel. Tørr autoritet. Fakta, ikke adjektiver. Melanin-kjeden og tyrosinase-mekanismen er det første seeren ser. Ingenting om "gyllen glød" — det handler om "melaninproduksjon optimalisert med kobber og betakaroten".

**Strukturelt**:
- Header: Minimal, institusjonell. "Klinisk Ernæringsvitenskap" eller bare Ditt Produkt logo + "Vitenskaplig Informasjonsark" uten magasinestetikk
- Seksjon 1: Melaninproduksjonskjeden som infografikk — stort og prominent, over ingress
- Seksjon 2: Sammenligningstabellen er hjertepunktet. Tydelig tabell: Ditt Produkt 20mg vs. 7-12mg hos andre
- Seksjon 3: PLOS ONE-referansen fremhevet i en styled "Klinisk referanse"-boks
- Testimonials: Komprimert, uten store portretter — bare sitater og navn
- Ingen CTA-bokser midt i teksten — kun én stor CTA etter all informasjon
- Fargepalett: Hvit, mørk grafittgrå, aksentgrønn (medisinsk tillit)

**Innholdshierarki**: Vitenskap først → Produkt som løsning → Testimonials som sekundær støtte → CTA sist

**Trade-off**: Konverterer bedre for analytiske/skeptiske kjøpere. Kan avskrekke emosjonelle kjøpere som vil se glødende hud-bilder.

---

### Variant B: "The Influencer Story" — Første person, sosial tillit
**Design-hypotese**: *Tillit bygges gjennom autentisk, personlig narrativ — ikke institusjonell autoritet.*

**Konsept**: Siden er fortalt i første person av Lene Angelica Nilsen. Ingen magasinhode — starter rett på hennes portrettbilde og navn, som et Instagram-langt innlegg eller et blogginnlegg. "Jeg testet 7 betakaroten-produkter over 2 år. Her er hva jeg lærte." Vitenskapen er vevd naturlig inn i historien hennes ("...og det var da jeg forstod at det handler om tyrosinase..."). Produktet intro kommer sent i historien — etter at seeren er investert i Lenes reise.

**Strukturelt**:
- Header: Ingen magasinhode. Sticky liten "Annonsørinnhold" ribbon øverst. Resten av headeren: Lenes store portrettbilde, navn, handle (@lene_angelica_n), "Influencer — skjønnhetsekspert"
- Seksjon 1: "Her er historien min" — Lenes intro i første person
- Seksjon 2: "Produkt 1–7: hva jeg fant" — raskt tekstbasert liste, med feil og "oransje skjær"-anekdote
- Seksjon 3: "Jeg oppdaget vitenskapen bak" — tyrosinase og betakaroten forklart som Lenes aha-moment
- Seksjon 4: "Ditt Produkt var eneste vinner — her er hvorfor" (ingredienser)
- CTA: Lenes personlige anbefaling, ikke produkt-pitch
- Marianne-historien: Kort, som en kommentar/reply fra en annen bruker
- Estetikk: Varmere, mykere. Sand/krem/gull. Runde bildeinnramninger. Mer whitespace. Ingen strenge bokser.

**Trade-off**: Sterkt for 25-40 år sosiale-medie-native kvinner. Kan virke "for reklamete" for analytiske kjøpere.

---

### Variant C: "The Visual Journey" — Bildefortelling
**Design-hypotese**: *Konvertering drives av visuell aspirasjon, ikke av lesing.*

**Konsept**: Siden er strukturert rundt den 8-ukers transformasjonsreisen. Hvert "kapittel" er en uke, og navigasjon skjer visuelt. Enormt lite tekst — hvert avsnitt er max 2 setninger. Vitenskapen leveres som bildetekster. Bilder er primær kommunikasjonskanal: hudclose-ups, ingrediensbilder, "before/after" side-om-side.

**Strukturelt**:
- Header: Magasinformat beholdt, men slankere
- Hero: Stort 16:9 split-bilde — blek hud vs. gyllen hud, side om side. Ingen ingress under — bare "Ditt Produkt" og en gull-knapp
- Seksjoner er uker: "Uke 1-2 / Uke 3-4 / Uke 5-6 / Uke 7-8" som separate visuelt klare blokker med rikholdig bilde og minimal tekst
- Vitenskapsdelen: Infografikk (melanin-kjede som visuell animasjon-style diagram), ingen tekstblokker
- Ingredienser: 5 kort i en scrollbar horisontal rem, med store ingrediens-bilder
- Testimonials: Store portrettbilder, bare ett sitat, ingen løpende tekst
- CTA: Sticky bottom-bar hele veien (mobil-style sticky footer, desktop også)

**Trade-off**: Lavere friksjon, raskere konvertering for visuelle kjøpere. Taper informasjonsdybde — analytiske kjøpere vil savne forklaringene.

---

### Variant D: "The Quiz Funnel" — Personalisert inngang
**Design-hypotese**: *Relevansen av informasjon øker dramatisk når den presenteres som personlig svar på brukerens egen situasjon.*

**Konsept**: Siden åpner med en 3-spørsmåls quiz — "Finn ut hvorfor du ikke blir brun". Svarene bestemmer hvilke seksjoner som vises og hvilken overskrift-variant brukes. Eksempel:
- Spørsmål 1: "Hva er din hudtype?" (Type I blek / Type II lett / Type III lett brun)
- Spørsmål 2: "Har du hatt soleksem?" (Ja / Nei / Usikker)
- Spørsmål 3: "Har du prøvd betakaroten?" (Aldri / Ja, uten god effekt / Ja, oransje skjær)

Basert på svar: "Du er hudtype I med soleksem-tendens og dårlig erfaring med betakaroten — her er eksakt hva som skjer i kroppen din." Vitenskapen, ingrediensbeskrivelsene og testimonial-valget tilpasses til svaret (ingen faktisk serverlogikk — frontend conditional rendering basert på quiz-state).

**Strukturelt**:
- Header: Minimal "Annonsørinnhold" + Ditt Produkt logo
- Above the fold: Stor quiz-komponent. Ikke et bilde. Ikke en overskrift. Bare quizen.
- Resultater-side (etter quiz): Personlig headline + tilpassede seksjoner
- Vitenskapen: Etter quiz, relevant for brukerens situasjon
- CTA: Inline i resultatsiden, med "basert på din profil anbefaler vi..."
- Estetikk: Ren, minimal, interaktiv. Progresjonsindikatorer. Micro-animasjoner.

**Trade-off**: Høyest engasjement og mest relevant opplevelse. Høyest friksjon — noen vil avbryte quizen. Krever mer frontend-logikk.

---

## Implementering

### Teknisk oppsett
Alle 4 varianter bygges som isolerte mockup-komponenter i `artifacts/mockup-sandbox/src/components/mockups/vg-artikel-variations/`:
- `ScienceReport.tsx`
- `InfluencerStory.tsx`
- `VisualJourney.tsx`
- `QuizFunnel.tsx`

Hvert er en komplett scrollbar landing page-komponent. OrderSection er stubbet (knapp som scroller til et dummy-element).

### Canvas-plassering
4 iframes i en horisontal rad på canvas, 390px bred (mobil-format, da siden er primært mobile-first), høyde 844px.

### Bilder
Eksisterende prosjektbilder er tilgjengelig i `client/src/assets/` — kopier relevante til `artifacts/mockup-sandbox/public/images/`:
- `generated_images/tanned_scandinavian_woman_natural_portrait.png` → Marianne
- `generated_images/scandinavian_influencer_portrait_golden_tan.png` → Lene
- `generated_images/golden_summer_beach_sunset_scene.png` → Hero
- `HWO_RT_flaske_og_boks_PNG_dark_shadow_1768851746816.png` → Produktbilde

### Subagent-orkestrering
Bruk 4 parallelle DESIGN-subagenter — en per variant. Gi hvert et designbrief hentet fra dette dokumentet. Fortell dem: "Each variation must represent a distinct design hypothesis. Do not produce variations that differ only in color, font, or spacing."

### Done looks like
- 4 iframes på canvas, live og scrollbare
- Hvert representerer en distinkt konseptuell tilnærming til native annonsesiden
- Bruker kan sammenligne og identifisere fremvoksende preferanser
- Komponentfiler klare for eventuell graduate-til-produksjon