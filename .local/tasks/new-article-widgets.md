# Nye innholdswidgets for artikkelredigereren

## What & Why
Artikkelredigereren mangler flere viktige innholdstyper som er standard i moderne CMS-løsninger. Nye widgets vil gi innholdsskapere flere verktøy for å bygge engasjerende, konverterende artikler – spesielt kundevurderinger, sjekklister, fordeler/ulemper-lister og statistikkblokker.

## Done looks like
- I redigereren kan man sette inn 4 nye widgets via `/`-menyen og `+`-knappen:
  1. **Testimonial-blokk** — Stilisert kundesitat med navn, rolle/alder og valgfritt bilde. Visuelt tydelig adskilt fra vanlig sitat (blockquote). Ulike stilvalg (lys/mørk).
  2. **Fordeler/Ulemper (Pros/Cons)** — To-kolonne liste med grønne haker (fordeler) og røde kryss (ulemper). Redigerbare titler og punkter. Legg til/fjern punkter.
  3. **Sjekkliste** — Interaktiv avkrysningsliste der lesere kan krysse av punkter. Redigerbare punkter med legg til/fjern-funksjon. I redigereren vises de som redigerbare tekstfelt.
  4. **Statistikk/Tall-blokk** — Visuelt fremhevede nøkkeltall (f.eks. "500+", "98%") med ledetekst under hvert tall. Støtter 2–4 tall side om side. Konfigurerbar bakgrunnsfarge.
- Alle widgets følger eksisterende designspråk (gull/stein-fargepalett, Playfair Display-headings)
- Alle widgets vises korrekt i den offentlige artikkelvisningen (ikke bare i redigereren)
- Alle widgets er tilgjengelige som blokkmønstre (BlockPatterns) med fornuftige standardverdier
- Alle interaktive elementer har `data-testid`-attributter

## Out of scope
- Sosiale medier-embed (Instagram, Twitter)
- Kart-embed
- Filnedlasting-blokk
- Før/Etter bildesammenligning
- Endringer i eksisterende widgets

## Tasks
1. Opprett `TestimonialWidget.tsx` med Tiptap Node-extension og React-komponent. Attributter: sitat, navn, rolle, bildURL, stil (lys/mørk). Følg nøyaktig samme mønster som CTAWidget (Node.create, addAttributes, parseHTML, renderHTML, addNodeView med ReactNodeViewRenderer).
2. Opprett `ProsConsWidget.tsx` med to redigerbare lister (fordeler/ulemper). Attributter: prosTitle, consTitle, pros (string[]), cons (string[]). Legg til/fjern-knapper for hvert punkt.
3. Opprett `ChecklistWidget.tsx` med redigerbare avkrysningspunkter. Attributter: title, items (array med tekst og checked-status). Interaktiv på den offentlige siden.
4. Opprett `StatsWidget.tsx` for å vise 2–4 nøkkeltall. Attributter: items (array med value og label), stil (lys/mørk). Responsivt rutenett.
5. Eksporter alle nye extensions fra `editor-widgets/index.ts` og registrer dem i `RichTextEditor.tsx` sin extensions-array.
6. Legg til slash-kommandoer for alle 4 nye widgets i `SlashCommand.tsx` under kategorien "widgets".
7. Legg til ferdig-blokkmønstre for alle 4 widgets i `BlockPatterns.ts` under passende kategorier.
8. Oppdater `article-widgets.ts` med regex-basert rendering for alle 4 nye widgets for den offentlige artikkelvisningen. Sørg for at data-attributtene i renderHTML matcher det processWidgets forventer.
9. Oppdater den offentlige artikkelsiden (`artikkel.tsx` og/eller `article.tsx`) hvis nødvendig for å støtte de nye widget-typene.

## Relevant files
- `client/src/components/editor-widgets/CTAWidget.tsx`
- `client/src/components/editor-widgets/CalloutWidget.tsx`
- `client/src/components/editor-widgets/AccordionWidget.tsx`
- `client/src/components/editor-widgets/SlashCommand.tsx`
- `client/src/components/editor-widgets/BlockPatterns.ts`
- `client/src/components/editor-widgets/index.ts`
- `client/src/components/RichTextEditor.tsx:62-74,316-328`
- `client/src/lib/article-widgets.ts`
- `client/src/pages/artikkel.tsx`
- `client/src/pages/article.tsx`
