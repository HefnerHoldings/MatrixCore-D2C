# Tema- og blokk-system per front

## What & Why
I dag er per-front-styling begrenset til logo, primær-farge og fritt JSON-tilleggs-data, mens blokk-typene i landings-byggeren er hardkodet i React-koden. For at hver front skal kunne ha helt distinkt design uten kode, og for at vi skal kunne lansere nye fronter med ferdige template-temaer (slik WordPress har temaer og Gutenberg har blokker), må theme-systemet og blokk-biblioteket flyttes til databasen og bli redigerbart fra admin.

## Done looks like
- Ny side "Tema" under Innhold der admin kan velge mellom flere ferdige tema-templater (Royal Luksus, Klinisk Minimal, Editorial Magasin, Glassmorf Moderne) og se levende forhåndsvisning
- Hvert tema-felt (font-familie, font-skala, farge-palett, knapp-stil, hjørne-radius, skygger, hero-stil) kan finjusteres per front og lagres i database
- Endring i tema reflekteres i landings-byggeren og faktisk front innen 5 sekunder uten redeploy
- Ny side "Blokk-bibliotek" viser alle tilgjengelige blokk-typer (hero, produktrutenett, anmeldelser, sammenligning, FAQ, vitnemål, kunngjøring, video) som data-drevet liste fra database
- Admin kan opprette egne blokk-varianter (kopier eksisterende, endre standardverdier, lagre som ny variant) som blir tilgjengelig i landings-byggeren
- Blokk-definisjoner versjoneres og kan overstyres per front (samme blokk-type kan ha annen styling for Ditt Produkt vs Ditt Selskap)
- Eksport/import av tema som JSON så samme look kan deles mellom fronter eller backupes
- Eksisterende landingssider fortsetter å fungere uten endring etter migrasjon

## Out of scope
- Tema-marketplace med tredjeparts-temaer — kommer senere
- Custom JavaScript/HTML-blokker (sikkerhets-implikasjoner) — kun strukturerte blokker i v1
- Visuell drag-and-drop på tvers av blokk-grenser — beholder dagens kanvas-modell

## Steps
1. **Datamodell** — Nye tabeller `themes` (id, name, kind: built_in / custom, definition: JSONB med farger/fonter/avstander/radius), `front_theme_overrides` (front_id, theme_id, overrides: JSONB), `block_definitions` (id, kind, version, schema: JSONB med felt-definisjoner, default_styling: JSONB), `block_variants` (id, base_block_id, name, overrides: JSONB).
2. **Migrer hardkodede blokker til DB** — Trekk blokk-definisjonene ut av `bibliotek`-konstanten i landings-byggeren og inn i `block_definitions`-tabellen som seed-data. Landings-byggeren leser fra DB istedenfor konstant.
3. **Tema-engine på frontend** — `ThemeProvider` som leser aktiv front sin tema-konfig + overrides og injiserer som CSS-variabler. Komponent-biblioteket bruker variablene.
4. **Tema-side i admin** — Ny route under Innhold med tema-galleri (kort med forhåndsvisning), aktiv tema-valg per front, og finjusterings-panel (farge-velger, font-velger, knapp-stil, radius-slider) med levende forhåndsvisning av landingssider og produktkort.
5. **Blokk-bibliotek-side** — Ny route under Innhold som lister alle blokk-typer med antall bruk og mulighet for å opprette egen variant. Variant-editor viser blokk-skjemaet og lar admin sette nye standardverdier.
6. **Front-spesifikke blokk-overstyringer** — I tema-side: per-front-tab der samme blokk kan se annerledes ut. Lagres i `front_theme_overrides.overrides.blocks`.
7. **Eksport/import** — Knapp for å laste ned aktivt tema som JSON og last opp tema-fil for å aktivere på en front.
8. **Tester** — Dekk: tema-merge-logikk (default → tema → front-override), blokk-renderer for migrerte blokker, eksport/import roundtrip.

## Relevant files
- `client/src/pages/admin/_shell/LandingsBygger.tsx`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/contexts/ThemeContext.tsx`
- `shared/schema/fronts.ts`
- `server/services/front-resolver.ts`
