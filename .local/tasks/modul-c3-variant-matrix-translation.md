# Variantmatrise + AI-oversettelse (C)

## What & Why
PIM/DAM MVP-1 er levert. Det som gjenstår er bulk-redigering av varianter (størrelse × farge × materiale med per-variant SKU/EAN) og AI-oversettelse av produkttekst på tvers av språk for multi-currency/multi-market.

## Done looks like
- Matrise-editor: aksene defineres pr. produkt (størrelse, farge, ...), genererer alle kombinasjoner
- Hver celle viser pris, lager, SKU, EAN, bilde — kan redigeres inline eller bulk via CSV-paste
- AI-oversettelses-knapp pr. produkt eller hel kategori: oversetter navn/beskrivelse til alle aktive språk via Claude, med diff-godkjenning før publisering
- Per-språk DAM-tagger (alt-tekst, captions) auto-oversettes
- Lisens/utløp pr. DAM-asset registreres, varsel ved utløp
- Storefront/feed-generator velger riktig språk basert på storefront-locale

## Out of scope
- Full PIM-import fra eksterne PIM-er (egen oppgave)
- RTL-språk (kommer senere)

## Steps
1. **Variant-skjema-utvidelse** — Tillat at varianter defineres som matrise (akse-definisjon + celle-overrides) i tillegg til dagens flate liste.
2. **Matrise-editor-UI** — Tabell med klikk-redigering, bulk-paste fra Excel, masseoperasjoner (alle XL +50 kr).
3. **AI-oversettelse-tjeneste** — Claude-prompt med produkt-kontekst, batch-kall for kostnads-effektivitet, diff-view før publisering.
4. **Per-språk-felt-modell** — Eksisterende `localized_strings`-mønster utvides til DAM-assets.
5. **DAM-rights-håndtering** — Lisens-type, gyldig-fra/til, kilde, brukstillatelse pr. asset.
6. **Storefront-locale-routing** — Storefront-v1 returnerer riktig språk basert på forespurt locale.
7. **Feed-generator-oppdatering** — Google/Amazon-feeder bruker oversatte felter pr. mål-marked.

## Relevant files
- `server/services/pim/`
- `server/services/dam/`
- `client/src/pages/admin/_shell/`
- `shared/schema/pim.ts`
- `docs/utvidelser/C-pim-dam.md`
