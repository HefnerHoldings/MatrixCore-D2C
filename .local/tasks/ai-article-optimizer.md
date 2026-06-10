# AI Artikkeloptimalisering

## What & Why
Ny "AI Verktøy"-fane i ArticleStudio sidemeny som gir automatisk analyse av den publiserte artikkelen slik den ser ut for brukere, med AI-drevne forbedringsforslag som kan aksepteres og utføres automatisk. Inkluderer versjonslogg med angre-funksjon, teknisk SEO/LLM-vurdering, og salgstrigger-analyse.

Formålet er å gi redaktøren et kraftig, ett-klikks optimaliseringsverktøy som kombinerer live-analyse med automatisk AI-forbedring — uten at redaktøren trenger å gjøre manuelle endringer selv.

## Done looks like
- Ny fane "AI" med ikon (Wand2 eller Sparkles) i høyre sidepanel i ArticleStudio, mellom eksisterende faner
- Når fanen åpnes: automatisk analyse av artikkelen med vurdering av innhold, bilder, lenker, oppsett, SEO, LLM-optimalisering og salgstriggere
- Analysekort med fargekodede score-indikatorer (grønn/gul/rød) for hver kategori
- Hvert analysekort viser konkrete forbedringsforslag med "Aksepter"-knapp
- Når et forslag aksepteres: AI utfører endringen automatisk i artikkelen (oppdaterer innhold, legger til lenker, forbedrer tekst osv.)
- Versjonslogg i bunnen av panelet som viser alle AI-endringer med tidsstempel og beskrivelse
- Angre-knapp på hver versjon som ruller tilbake til forrige tilstand
- Analyse-kategorier inkluderer: Innholdskvalitet, Bildestrategi, Lenkestrategi, Strukturvurdering, SEO-teknisk, LLM/GEO-optimalisering, Salgstriggere/konvertering
- Batch-knapp "Optimaliser alt" som kjører alle anbefalte forbedringer i sekvens

## Out of scope
- Endringer i SEOScorePanel eller eksisterende Score-fane (de forblir som de er)
- Endring av eksisterende AI Assistent-seksjonen i SEO-fanen
- Automatisk publisering etter endringer (redaktøren må lagre manuelt)
- Ekstern crawling av live URL (analysen jobber på innholdet i editoren)

## Tasks
1. **Backend analyse-endepunkt** — Nytt `POST /api/ai/article-audit` endepunkt som tar artikkelinnhold + metadata og returnerer en strukturert analyse med forbedringsforslag per kategori (innhold, bilder, lenker, struktur, SEO, LLM, salg). Bruk Anthropic Claude for dyp innholdsanalyse. Returnerer forslag med type, beskrivelse, prioritet og maskinlesbar action-payload.

2. **Backend forbedring-endepunkt** — Nytt `POST /api/ai/apply-suggestion` endepunkt som tar en artikkel-ID og et forslag (action-type + payload), utfører forbedringen via Claude (f.eks. omskriv avsnitt, legg til lenker, forbedre overskrifter), lagrer en versjon automatisk FØR endringen, og returnerer oppdatert innhold.

3. **Backend batch-optimalisering** — Nytt `POST /api/ai/batch-optimize` endepunkt som tar artikkel-ID og en liste med aksepterte forslag, utfører dem sekvensielt med versjonering mellom hvert steg, og returnerer samlet resultat.

4. **Frontend AI-fane i sidepanelet** — Ny `RightTab`-verdi "ai" med Wand2-ikon. Rendrer `ArticleAIPanel` komponent som viser analyseresultater gruppert per kategori med score-indikatorer. Hvert forslag har aksepter-knapp som kaller apply-suggestion. Inkluderer "Analyser"-knapp for å trigge ny analyse og "Optimaliser alt" for batch.

5. **Frontend versjonslogg med angre** — I bunnen av AI-panelet: liste over AI-utførte endringer med tidsstempel, type endring, og angre-knapp som bruker eksisterende versjon-restore mekanisme. Viser siste 10 AI-endringer.

6. **Salgstrigger-analyse** — Analysemodulen vurderer artikkelens konverteringspotensial: CTAs, produktreferanser, tilbudsspråk, social proof, prisnevning, og urgency-elementer. Gir konkrete forslag for å styrke salgsvinkel uten å virke pushy.

## Relevant files
- `client/src/pages/admin/ArticleStudio.tsx:88,1232-1685`
- `client/src/components/admin/SEOScorePanel.tsx`
- `server/seo-scorer.ts`
- `server/anthropic.ts`
- `server/routes/content-analytics.ts`
- `server/routes/content.ts`
- `server/routes/media-seo.ts`
- `shared/schema.ts`
- `server/storage.ts`
