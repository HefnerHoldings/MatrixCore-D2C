# Samlet Merkevare-kontekst-flate

## What & Why
Plattformen har tre kraftige kontekst-systemer som styrer all AI-genering, men de er i dag isolerte og delvis usynlige fra admin: BrandbookPage (brand voice/regler), Kaptein (system-prompt for AI-chat), og Creative DNA (annonse-kontekst). Samle dem i én tydelig "Merkevare-kontekst"-seksjon slik at kjøpmannen har én klar inngang for å styre tonen som går gjennom alle AI-genereringer.

## Done looks like
- Ny "Merkevare"-seksjon i admin-shellen (foreslått under MatrixCore → VERKTØY eller ny ORG-seksjon "Merkevare") med tre undersider:
  - Brandbook (eksisterende BrandbookPage)
  - AI-stemme (read-only visning av Kaptein-context med mulighet til å redigere prompt-komponenter)
  - Annonse-DNA (eksisterende Creative DNA-flate)
- Hver underside lenker tydelig til de andre to ("Disse innstillingene påvirker også …").
- Ett samlet hjelpe-banner øverst som forklarer hvordan de tre systemene henger sammen.
- Ingen funksjonell regresjon i eksisterende Brandbook eller Creative DNA.

## Out of scope
- Sammenslåing av datamodellene (brandbooks/brand_rules/creative_dna forblir separate tabeller).
- Ny AI-funksjonalitet — kun samling og synliggjøring av eksisterende verktøy.
- Endringer i selve Kaptein-context-genereringen.

## Steps
1. **Definér seksjon og navigasjon** — Bestem plassering (MatrixCore vs. ORG vs. Marked) og legg til tre nav-items + matchende routes.
2. **AI-stemme-side** — Bygg ny side som viser current Kaptein-context og lar admin redigere relevante deler (system-prompt-tone, brand-voice-overrides).
3. **Krysslenker og forklaringsbanner** — Legg til "Se også"-blokker mellom de tre flatene og et samlet info-banner.
4. **Validering** — Manuell sjekk: admin kan navigere mellom alle tre flater, lagre endringer, og se at AI-output reflekterer endringene.

## Relevant files
- `client/src/components/admin/BrandbookPage.tsx`
- `server/kaptein-context.ts`
- `server/routes/kaptein.ts`
- `server/routes/brandbook.ts`
- `server/routes/creative-intelligence.ts`
- `shared/schema/intelligence.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_routes.ts`
