# Fjern «prøv»-markedsføringsspråk fra offentlige sider

## What & Why
Alle CTA-er og salgskopi på offentlige sider bruker «prøv», «prøvepakke» o.l.
Ønsket er at siden aldri skal antyde at produktet er et eksperiment eller prøve — det er et kjøp.
Unntak: kundeuttalelser og ekspertuttalelser der folk naturlig sier «jeg prøvde», samt interne admin-feilmeldinger («Prøv igjen»).

## Done looks like
- Hero-knappen leser «Kjøp Ditt Produkt nå» i stedet for «Prøv Ditt Produkt nå»
- Alle CTA-knapper og overskrifter på landing pages bruker «Kjøp», «Bestill» eller tilsvarende
- Ingen markedsføringskopi på offentlige sider inneholder ordet «prøv» i en salgskontekst
- Kundeuttalelser og redaksjonelt innhold der «prøvd» er brukt naturlig — beholdes urørt

## Out of scope
- Admin-panelet («Prøv igjen» i feilmeldinger — beholdes)
- Kundeuttalelser og personlige historier der «prøvde» er en del av sitatet
- «prøvelse» (betyr noe annet, ikke relevant)
- Innhold i artikler der «prøvd» er en naturlig del av konteksten

## Tasks
1. **Hero-knapp** — Endre fallback-teksten «Prøv Ditt Produkt nå» til «Kjøp Ditt Produkt nå» i Hero.tsx linje 275.

2. **Landing pages** — Endre alle «Prøv Ditt Produkt»-CTA-er i NaturligGlodPage, VitenskapPage, FilmPage, VGArtikelPage og maksimal-opptak til «Kjøp»-varianter.

3. **Historier og produktsider** — Endre «Prøv selv»-knapper i stories.tsx og story-lene.tsx til «Kjøp nå», og CTA-overskriften «Klar til å prøve selv?» til «Klar til å kjøpe?»

4. **Øvrige produktsider og vilkår** — Endre «Prøv Ditt Produkt»-CTA i teknologi.tsx og virkestoffer.tsx; «prøvepakke» i slik-fungerer-det.tsx til «startpakke»; «prøvepakken» i vilkar.tsx til «startpakken»; og redaktør-maler i BlockPatterns.ts.

## Relevant files
- `client/src/components/landing/Hero.tsx:275`
- `client/src/pages/landing/NaturligGlodPage.tsx`
- `client/src/pages/landing/VitenskapPage.tsx`
- `client/src/pages/landing/FilmPage.tsx`
- `client/src/pages/landing/VGArtikelPage.tsx`
- `client/src/pages/maksimal-opptak.tsx`
- `client/src/pages/stories.tsx`
- `client/src/pages/story-lene.tsx`
- `client/src/pages/teknologi.tsx`
- `client/src/pages/virkestoffer.tsx`
- `client/src/pages/slik-fungerer-det.tsx`
- `client/src/pages/vilkar.tsx`
- `client/src/components/editor-widgets/BlockPatterns.ts`
