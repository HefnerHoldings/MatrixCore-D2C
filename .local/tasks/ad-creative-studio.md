# Annonsestudio — MatrixCORE

## What & Why

Bygger et fullstendig annonsestudio i MatrixCORE der Ditt Produkt kan:
1. **Brainstorme vinklinger** — AI genererer 6–8 strategiske angles/hooks for kampanjen (vitenskaplig, UGC, problem/løsning, tidspress, sosial bevis, etc.) som utgangspunkt for kreativt arbeid
2. **Generere platform-spesifikk kopi** — korrekte tegngrenser og format for VG Native, Facebook, Google Display, TikTok og Instagram
3. **Generere annonsegrafik** — AI-genererte bilder i riktig format/ratio (1200×627 for VG/Facebook, 1:1 for feed, 9:16 for stories/TikTok)
4. **Forhåndsvise annonser** — se hvordan annonsen ser ut i VG native-ramme, Facebook feed og Instagram story

Eksisterende `generateAdCopy` i `server/anthropic.ts` og `AdsManagerTab.tsx` dekker Facebook-format + 6 copy-frameworks, men mangler vinkling-steg, grafikkgenerering, multi-plattform format og visuell preview.

## Done looks like

1. **Ny "Annonsestudio"-underseksjon** i KampanjerTab — knapp "Annonsestudio" i KampanjerDashboard åpner ny `AdCreativeStudioTab.tsx`.

2. **Steg 1 — Vinklingsbrainstorm**:
   - Bruker skriver inn (eller velger eksisterende kampanje): produktkontekst, målgruppe, sesong/situasjon, mål
   - "Generer vinklinger"-knapp → AI returnerer 6–8 kort med hver:
     - Vinklingstype (Vitenskaplig / Sosial bevis / Problem-løsning / Tidspress / UGC / Nyhet / Emosjonell / Humor)
     - Eksempel-hook (2–3 setninger)
     - Anbefalt plattform for denne vinklingen
     - Anbefalt format/CTA
   - Bruker klikker på én vinkling → går til steg 2 med denne som kontekst

3. **Steg 2 — Kopi-generator** (utvidelse av eksisterende):
   - Velg plattform: VG Native / Facebook / Google Display / TikTok / Instagram
   - Plattform-spesifikke tegngrenser vises med live teller og fargeindikator:
     - VG Native: overskrift 50 tegn, ingresstext 90 tegn, CTA-knapp 20 tegn
     - Facebook: primærtekst 125 tegn (synlig), overskrift 40 tegn, beskrivelse 30 tegn
     - Google Display: overskrift A 30 tegn, overskrift B 30 tegn, beskrivelse 90 tegn
     - TikTok: hook (5 sek script), tekst 100 tegn
     - Instagram: primærtekst 125 tegn, ingen overskrift, hashtag-forslag
   - AI genererer 3 kopivarianter basert på valgt vinkling + plattformformat
   - Kopier-til-utklippstavle per felt

4. **Steg 3 — Grafikkgenerator**:
   - Velg bildestil: Produkt (flaske + gradient), Livsstil (person/natur), Minimalist (tekst + farge), UGC-look (rå selfie-stil)
   - Velg format: Horisontal 1200×627 (VG/FB), Kvadrat 1:1 (Feed), Vertikal 9:16 (Stories/TikTok)
   - AI-bildegenerering basert på valgt vinkling, stil og format
   - Genererte bilder vises som miniatyr — klikk for full visning, nedlasting
   - Opp til 3 bilder genereres simultant for sammenligning
   - Lagre valgt bilde til annonse-kreativen (kobles til eksisterende `adCreatives.imagePath`)

5. **Steg 4 — Annonseforhåndsvisning**:
   - Velg plattform-preview: VG.no native, Facebook Feed, Instagram Feed, TikTok-lignende
   - Statisk mockup-ramme (CSS-basert, ikke ekte nettsted) viser annonsen som den vil se ut
   - For VG: beige redaksjonell stil med "Annonse"-merke øverst, VG-logo i hjørne
   - For Facebook: hvit kortbakgrunn, profilbilde (Ditt Produkt logo), "Sponset" tekst
   - For Instagram: mørk bakgrunn, Stories-format med swipe-up
   - En-klikk: eksporter preview som PNG

6. **Kobling til kampanjer (Task #20)**:
   - "Legg til i kampanje"-knapp lagrer generert kopi + bilde direkte som en ny `adCreative` + `adCreativeVariant` under valgt kampanje
   - UTM-URL genereres automatisk basert på kampanjeinnstillinger (fra Task #20)

## Out of scope

- Faktisk publisering til Facebook Ads Manager / VG direkte API (manuell nedlasting)
- Video-generering (kun statisk bilde)
- A/B-testing av grafikkgenerering (Task #20 håndterer A/B-analyse)
- Reell VG.no-side-preview (kun CSS-mockup)

## Tasks

1. **Vinklings-AI-funksjon** — Legg til ny `generateAdAngles(params)` funksjon i `server/anthropic.ts` som returnerer 6–8 strategiske vinklinger med type, eksempel-hook, anbefalt plattform og CTA. Legg til API-rute `POST /api/admin/ads/generate-angles` i `server/routes/ads.ts`.

2. **Platform-format-utvidelse** — Oppdater eksisterende `generateAdCopy` og API-rute til å ta inn `platform` (vg_native / facebook / google_display / tiktok / instagram) og justere prompt med korrekte tegngrenser. Returner platform-annoterte felt.

3. **Grafikkgenererings-integrasjon** — Ny API-rute `POST /api/admin/ads/generate-image` som tar vinkling, stil og format → genererer bilde via eksisterende AI image-generering i prosjektet → lagrer til Object Storage → returnerer URL. Koble til adCreatives.imagePath ved lagring.

4. **Admin UI — AdCreativeStudioTab** — Ny komponent `AdCreativeStudioTab.tsx` registrert i `KampanjerTab` og `KampanjerDashboard`. Steg-for-steg wizard (4 steg: Vinklinger → Kopi → Grafikk → Preview) med stepper-navigasjon. Stone-palette, flat design, ingen rounded-xl/shadows.

5. **Platform-spesifikke tegngrenser** — Komponent `PlatformCopyEditor.tsx` med live tegntelller og fargeindikator per plattform. Brukes i steg 2 av wizarden.

6. **CSS-annonseforhåndsvisning** — Komponent `AdPreviewMockup.tsx` med CSS-baserte mockup-rammer for VG native, Facebook feed, Instagram story. Eksporter som PNG via html2canvas eller tilsvarende.

## Relevant files

- `server/anthropic.ts:914-975` (generateAdCopy som utgangspunkt)
- `server/routes/ads.ts` (legg til generate-angles og generate-image ruter)
- `client/src/components/admin/KampanjerTab.tsx`
- `client/src/components/admin/KampanjerDashboard.tsx`
- `client/src/components/admin/AdsManagerTab.tsx` (referanse for eksisterende kopigenerering)
- `shared/schema.ts:1800-1830` (adCreatives — koble generert materiale hit)
