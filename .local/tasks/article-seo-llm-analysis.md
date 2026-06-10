# Artikkel SEO + LLM Analyse med AI Auto-fiks

## What & Why

Biblioteket av artikler har allerede fire score-dimensjoner (SEO, LLM, LIX, Konvertering) beregnet av `scoreArticle()` og lagret i databasen. Det finnes API-ruter for å auditere og batch-optimalisere enkeltartikler. Det som mangler er en samlet UI der admin kan:
1. Se **alle artikler** med scores og konkrete fiksmuligheter på én side
2. **Huke av** nøyaktig hvilke fikser AI skal utføre per artikkel
3. Trykke **"Utfør"** og se AI jobbe gjennom listen med progress per fiks

Analysen bruker den eksisterende regelbaserte scoreren (ingen AI-kall, øyeblikkelig) — AI brukes kun ved selve gjennomføringen. Det gir en responsiv UX.

## Done looks like

- En ny under-tab **"Analyse & Fiks"** i Innhold-seksjonen (Innholdsytelse-seksjonen i admin)
- En tabell viser alle publiserte og kladde-artikler med score-chips: SEO, LLM, LIX, Konv. i farger (rød <50, gul 50-75, grønn >75)
- Tabellen er sortert etter "mest forbedringspotensial" som standard
- Klikk på en artikkelrad → utvider en liste med 1-12 konkrete fikser gruppert i fire kategorier:
  - **SEO:** Meta-tittel, meta-beskrivelse, interne lenker, FAQ-schema, overskriftsstruktur
  - **LLM:** Kort svar, definisjoner, kildehenvisninger, faktatetthet
  - **Lesbarhet:** Setningslengde/kompleksitet
  - **Konvertering:** CTA-seksjon, social proof
- Hvert fiks-punkt viser: avkrysningsboks + konkret beskrivelse ("Meta-tittel er 78 tegn — skrives om til maks 60") + alvorlighetsindikator (kritisk / advarsel)
- Admin kan huke av fikser på tvers av flere artikler
- Klikk **"Utfør N fikser"** → bekreftelsesboks → AI utfører én etter én med progress-linje og status (✓ fullført / ✗ feilet) per fiks
- Etter fullføring: scores oppdateres automatisk og endringer vises

## Out of scope

- Fullstendig artikkel-omskriving (kun målrettede felt- og seksjonsfikser)
- LIX-fiks (setningsnivå-omskriving) — flagges som "Manuell anbefaling" uten AI-knapp
- Konverteringsfiks implementert som AI (kan vises som anbefaling til manuell handling)

## Tasks

1. **Backend: analyse-endepunkt** — Ny rute `GET /api/admin/articles/fix-opportunities` som kjører `scoreArticle()` på alle artikler og returnerer en array med artikler inkl. alle `ScoreDetail`-oppføringer med status `'bad'` eller `'warning'`. Mapper hvert `ScoreDetail` til en maskinlesbar fix-type (f.eks. `meta_title`, `meta_description`, `internal_links`, `faq`, `headings`, `short_answer`, `definitions`, `citations`, `fact_density`). Returnerer også gjeldende score-verdier.

2. **Backend: fine-grained batch-fix** — Legg til støtte for de 9 nye fix-typene i `POST /api/ai/batch-optimize` i `server/routes/article-ai.ts`. Hver fix-type implementeres som et målrettet AI-kall:
   - `meta_title` → Generer ny meta-tittel (30-60 tegn med nøkkelord)
   - `meta_description` → Generer ny meta-beskrivelse (120-160 tegn)
   - `headings` → Restrukurer H2/H3 via `improveArticle`
   - `internal_links` → Legg til interne lenker via `enhanceWithInternalLinks`
   - `faq` → Generer/utvid FAQ-seksjon
   - `short_answer` → Sett inn kortsvarseksjon
   - `definitions` → Legg til begrepdefinisjoner
   - `citations` → Legg til kildehenvisninger
   - `fact_density` → Berik med konkrete tall og statistikk

3. **Frontend: Analyse & Fiks-tab** — Ny komponent `ArticleFixTab.tsx` registrert som sub-tab i `ContentAnalyticsTab` eller som eget `InnholdsytelseTab`-panel. Henter `/api/admin/articles/fix-opportunities` ved montering. Rendrer en tabell med artikler, ekspanderbare rader med avkrysningsliste per fix, og en "Utfør N fikser"-knapp som er aktiv når minst én fiks er valgt.

4. **Frontend: fix-utføring og progress** — Etter bekreftelse kaller UI `POST /api/ai/batch-optimize` sekvensielt per artikkel med valgte fix-typer. Viser en progress-linje med status per fiks (⏳ venter, 🔄 kjører, ✓ ferdig, ✗ feilet). Refresher score-tallene i tabellen etter at alle fikser for en artikkel er fullført.

## Relevant files

- `server/seo-scorer.ts` (scoreArticle, calculateSEOScore, calculateLLMScore — bruk direkte)
- `server/routes/article-ai.ts:311-583` (batch-optimize — utvid med nye fix-typer)
- `server/routes/article-ai.ts:82-173` (article-audit — referanse for AI-prompt-mønster)
- `server/anthropic.ts:272-296` (improveArticle)
- `server/anthropic.ts:1676-1750` (enhanceWithInternalLinks)
- `server/storage.ts` (getArticles, updateArticle, getArticleById)
- `client/src/components/admin/ContentAnalyticsTab.tsx` (ScoredArticle interface, eksisterende score-tabell — ny tab legges ved siden av)
- `client/src/components/admin/InnholdsytelseTab.tsx` (registrer ny tab her)
- `shared/schema.ts:85-105` (articles-tabell med score-felt)
