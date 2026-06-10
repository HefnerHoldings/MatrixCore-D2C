---
title: Fjern «prøv»/«risikofritt»/«prøvepakke» fra salgs- og markedsføringskopi
---
# Fjern «prøv»/«risikofritt»/«prøvepakke» fra salgs- og markedsføringskopi

  ## What & Why
  Salgskopien inneholder formuleringer som gir feil inntrykk:
  - «Prøv» og «prøvepakke» antyder at kunden tester noe gratis eller uten forpliktelse — det er et kjøp
  - «Risikofritt» kan ikke brukes: 14 dagers angrerett gjelder kun første pakke (velkomsttilbud), og kun ved uåpnet, ubrutt forsegling
  - «Prøv gratis i 14 dager» er direkte feil og kan tolkes som villedende markedsføring

  ## Done looks like
  - Ingen steder på offentlige sider bruker «prøv», «prøvepakke» eller «risikofritt» i en salgskontekst
  - Hero-knappen leser «Bestill Ditt Produkt nå»
  - «Prøvepakke» / «prøvepakken» er erstattet med «velkomsttilbud» / «velkomsttilbudet»
  - «risikofritt» og «Prøv gratis i 14 dager» er fjernet uten erstatning
  - Kundeuttalelser og redaksjonelt innhold der «prøvd» er en del av sitatet — beholdes urørt

  ## Out of scope
  - Admin-panelet («Prøv igjen» i feilmeldinger — beholdes)
  - Kundeuttalelser og personlige historier der «prøvde» er en del av sitatet
  - «prøvelse» (annet ord, irrelevant)

  ## Replacement guide

  | Gammel tekst | Ny tekst | Fil/kontekst |
  |---|---|---|
  | «Prøv Ditt Produkt nå» (CTA-knapp) | «Bestill Ditt Produkt nå» | Hero-knapp |
  | «Prøv Ditt Produkt — kr 179,-» | «Bestill Ditt Produkt — kr 179,-» | NaturligGlodPage |
  | «Prøv formelen — kr 179,-» | «Bestill Ditt Produkt — kr 179,-» | VitenskapPage (dropp «formelen» helt) |
  | «Prøv selv - 40% rabatt» (knapper i stories) | «Oppdag Ditt Produkt - 40% rabatt» | stories.tsx / story-lene.tsx |
  | «Klar til å prøve selv?» (overskrift) | «Opplev det selv» | story-lene.tsx |
  | «Gjør som Marianne — prøv Ditt Produkt» | «Gjør som Marianne — bestill Ditt Produkt» | VGArtikelPage |
  | «Klar for å prøve?» | «Klar til å bestille?» | FilmPage |
  | «Prøv Ditt Produkt og kjenn…» | «Bestill Ditt Produkt og kjenn…» | maksimal-opptak |
  | «prøvepakke» | «velkomsttilbud» | slik-fungerer-det |
  | «prøvepakken» | «velkomsttilbudet» | vilkar.tsx (juridisk tekst) |
  | «Prøv gratis i 14 dager — ingen forpliktelser.» | *Fjernes helt* | BlockPatterns |
  | «Prøv Ditt Produkt risikofritt» | «Bestill Ditt Produkt» | BlockPatterns |
  | «Prøv Ditt Produkt» (CTA) | «Bestill Ditt Produkt» | teknologi.tsx |
  | «Prøv Norges beste betakaroten» | «Bestill Norges beste betakaroten» | virkestoffer.tsx |

  ## Tasks
  1. **Hero-knapp** — Endre fallback-teksten til «Bestill Ditt Produkt nå».

  2. **Landing pages** — Endre alle Prøv-CTA-er i NaturligGlodPage, VitenskapPage (bruk «Bestill Ditt Produkt — kr 179,-»), FilmPage, VGArtikelPage og maksimal-opptak etter replacement guide.

  3. **Historier** — Endre «Prøv selv»-knapper i stories.tsx og story-lene.tsx til «Oppdag Ditt Produkt - 40% rabatt», og CTA-overskriften til «Opplev det selv».

  4. **Øvrige sider og vilkår** — Oppdater teknologi.tsx, virkestoffer.tsx; erstatt «prøvepakke» med «velkomsttilbud» i slik-fungerer-det.tsx; erstatt «prøvepakken» med «velkomsttilbudet» i vilkar.tsx.

  5. **Redaktør-maler (BlockPatterns)** — Fjern «risikofritt» og «Prøv gratis i 14 dager» helt; erstatt «Prøv Ditt Produkt risikofritt» med «Bestill Ditt Produkt».

  ## Relevant files
  - `client/src/components/landing/Hero.tsx:275`
  - `client/src/pages/landing/NaturligGlodPage.tsx`
  - `client/src/pages/landing/VitenskapPage.tsx:123`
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