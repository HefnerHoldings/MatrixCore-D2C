# Autopilot Pipeline Redesign — Oversiktlig, brukervennlig, resultatdrevet

## Bakgrunn
Artikkel-automatikken har vokst organisk og spredt funksjonalitet over mange filer og visninger. Brukeren må navigere mellom flere steder for å forstå status, justere instrukser og se resultater. Målet er å samle alt i én logisk, oversiktlig flyt uten å miste noen eksisterende funksjonalitet.

## Overordnet prinsipp
**Ingenting fjernes — alt reorganiseres.** Begge underliggende datasystemer (ContentProposals og ContentPlanItems) beholdes i backend. Endringene er primært i frontend-presentasjon og i nye backend-endepunkter for å koble resultater tilbake til pipelinen.

---

## Oppgave 1: Ny Pipeline-oversikt med statuskolonner og ytelsesdata

### Mål
Erstatt den fragmenterte visningen med én samlet, tydelig oversikt som viser hele livssyklusen fra planlegging til resultater.

### Ny tab-struktur for Autopilot-seksjonen
Erstatt dagens 5 sub-tabs med 4 klarere faner:

| Ny fane | Innhold | Erstatter |
|---------|---------|-----------|
| **Oversikt** | Kanban-board + ukeoppsummering + kalender | "Pipeline" + "Kø & Status" (slått sammen) |
| **Søkeord & Planer** | Keyword-verktøy + månedlige planer | Beholdes som i dag |
| **Innstillinger & AI-minne** | Samlet konfigurasjonspanel | "Innstillinger" + "AI-minne" (slått sammen) |
| **Resultater** | Ytelsesdata + AI-forbedringsforslag | Ny fane |

### Ny "Oversikt"-fane i detalj

**Øverst: Ukeoppsummering (alltid synlig)**
- Kompakt rad som viser: "Denne uken: 2 planlagt · 1 genereres · 3 til godkjenning · 5 publisert"
- Inkluderer total estimert søkevolum for ukens innhold
- Knapp: "Generer ukens artikler" for batch-kjøring

**Hovedvisning: Statuskolonner (Kanban-stil)**
Fem kolonner side om side:
1. **Planlagt** — Artikler med fremtidig dato, ennå ikke godkjent
2. **Klar** — Godkjente artikler som venter på generering
3. **Under arbeid** — Artikler som genereres nå (med fremdriftsindikator)
4. **Til godkjenning** — Genererte artikler som venter på review
5. **Publisert** — Siste 14 dagers publiserte artikler (med ytelsesmini-data)

**Hvert artikkelkort viser:**
- Tittel + søkeord + kategori
- Planlagt publiseringsdato
- Status-ikon med fargekode
- Handlingsknapp: "Godkjenn tema" / "Generer" / "Godkjenn artikkel" / "Publiser" (kontekstuelt)
- For publiserte: minivisning av visninger, konverteringer, SEO-score (hentes fra analytics)

**Veksle-knapp: Kolonne-visning ↔ Kalender-visning**
- Kalendervisningen beholdes nøyaktig som i dag (fra ContentPipeline)
- Begge visninger viser artikler fra BEGGE systemer (ContentProposals + ContentPlanItems)
- Default: Kolonne-visning

**Kø-filtrering beholdt:**
- Alle eksisterende filtre fra ContentPipeline beholdes (status, kategori, søkeord)
- "Avvist"-filter forblir tilgjengelig
- queueMode-logikken beholdes (skjuler "alle" og "publisert" i kø-modus)

### "Resultater"-fane i detalj

**Publiserte artikler med ytelsesdata:**
- Tabell over alle publiserte artikler med kolonner:
  - Tittel, publiseringsdato, søkeord
  - Sidevisninger (siste 7/30 dager)
  - Konverteringer (antall + rate)
  - SEO-score + LLM/GEO-score + LIX
  - Trend-pil (opp/ned vs. forrige periode)
  - AI-vurdering (kort ikon/badge: "Fungerer bra" / "Trenger forbedring" / "Undersøk")

**AI-forbedringsforslag (synlig, ikke gjemt):**
- Dedikert seksjon som viser proaktive anbefalinger:
  - "Artikkel X har høy trafikk men lav konvertering → Foreslår sterkere CTA"
  - "Artikkel Y har falt 30% i trafikk → Foreslår innholdsoppdatering"
  - "Korte artikler (< 1000 ord) konverterer 2x bedre enn lange → Vurder å justere standardlengde"
- Hver anbefaling har: "Bruk dette" / "Ignorer" / "Lag eksperiment"
- Backend: Bygger på eksisterende `/api/content-analytics/improvement-candidates` + ny aggregeringslogikk

### "Innstillinger & AI-minne" samlet fane

**Venstre kolonne: Innstillinger (alle eksisterende beholdt)**
- Autopilot on/off
- Publiseringsplan (artikler/uke, dager, lead time)
- Innholdsinnstillinger (tone, publikum, lengde, merkevarenivå)
- Bildestil-direktiv
- Kategorifordeling
- Review-innstillinger
- Stilguide

**Høyre kolonne: AI-minne og aktive regler**
- "AI bruker disse reglene nå" — live visning av alle aktive regler fra alle 3 lag:
  - Lag 1 (stilguide): Vises som oppsummering av kjerneinnstillinger
  - Lag 2 (redaksjonelle regler): Redigerbare kort med kategori, vekt, toggle
  - Lag 3 (ytelsesregler): Auto-genererte regler med "Lært fra" kilde
- Samlet instruksjonsforhåndsvisning: "Når AI genererer neste artikkel, bruker den disse instruksene:" med full klartekst-oppsummering
- Alle eksisterende AiMemoryTab-funksjoner beholdes (manuell regeloppretting, redigering, vekting)

### Filer som endres
- `client/src/components/admin/AutopilotSeksjon.tsx` — Ny tab-struktur, ny oversikt
- `client/src/components/ContentPipeline.tsx` — Refaktoreres til Kanban-kolonner + beholder alle eksisterende funksjoner
- `client/src/components/admin/ContentSettingsTab.tsx` — Layout-endring til side-ved-side med AI-minne
- `client/src/components/admin/AiMemoryTab.tsx` — Integreres visuelt med innstillinger
- `client/src/pages/admin/index.tsx` — Oppdatert sub-nav for autopilot (4 faner i stedet for 5 i sidebar, men AI-minne er nå sub-fane ikke sidebar-nav)
- Ny komponent: `PipelineKanbanBoard.tsx` — Kanban-visningen
- Ny komponent: `PipelineResultsTab.tsx` — Resultat- og forbedringsfane
- Nytt backend-endepunkt: `GET /api/admin/pipeline/unified-status` — Aggregerer data fra begge systemer
- Nytt backend-endepunkt: `GET /api/admin/pipeline/article-performance` — Ytelsesdata for publiserte pipeline-artikler
- Nytt backend-endepunkt: `GET /api/admin/pipeline/ai-suggestions` — Proaktive AI-forbedringsforslag

### Eksisterende funksjoner som bevares uendret
- ContentPipeline: Status ribbon, filters, per-artikkel editorial notes, content goals, search intent, manual step-by-step, "Kjør hele løpet", article preview modal, outline preview, bulk generation, quick-add fra kalender, SEO KPI-rad
- ContentPlanTab: Månedlige planer, AI bulk planning, manuell generering, estimated value, review queue, "Generer nå" per item
- ContentSettingsTab: ALLE innstillinger (autopilot toggle, publiseringsplan, innholdsinnstillinger, bildestil, kategorifordeling, review, stilguide, research, auto-tuning)
- AiMemoryTab: 3-lag modell, manuell regeloppretting, redigering, vekting, ytelsesbaserte auto-regler
- Content review: Seksjon-for-seksjon feedback, AI revision, magic links, quality scoring, auto-improve
- AutopilotReviewQueue: Quality gate, bulk approve/reject, targeting recommendations

---

## Oppgave 2: AI Eksperiment-system og bildeforhåndsvisning

### Mål
Gi brukeren mulighet til å teste nye strategier over tid, se om de fungerer, og automatisk rulle tilbake om de ikke gir resultater. Pluss bedre kontroll over bildevalg.

### AI Eksperiment-system

**Konsept: "Prøv ny strategi i X dager"**
- Bruker kan opprette et eksperiment fra Resultat-fanen: f.eks. "Test kortere artikler (800 ord) i 14 dager"
- Systemet husker baseline (nåværende innstillinger og gjennomsnittlig ytelse)
- Under eksperimentperioden brukes de justerte innstillingene for alle nye artikler
- Etter perioden: AI sammenligner resultater mot baseline og presenterer rapport:
  - "Kortere artikler ga 15% høyere konvertering men 20% lavere trafikk"
  - Anbefaling: "Behold" / "Rull tilbake" / "Juster videre"
- Bruker velger handling; "Rull tilbake" reverserer til forrige innstillinger umiddelbart

**Eksperiment-typer som støttes:**
- Artikkel-lengde (kort vs. lang)
- Tone (uformell vs. faglig)
- CTA-strategi (subtil vs. direkte)
- Bildestil (stock vs. AI-generert)
- Publiseringsfrekvens

**Datamodell:**
```
content_experiments:
  id, name, type, 
  baseline_settings (JSON), experiment_settings (JSON),
  start_date, end_date, status (active/completed/reverted),
  baseline_metrics (JSON), experiment_metrics (JSON),
  ai_recommendation, user_decision
```

**UI-plassering:**
- Opprett: Fra "Resultater"-fanen via "Lag eksperiment"-knapp (tilgjengelig på AI-forbedringsforslag)
- Overvåk: Synlig banner øverst i Oversikt-fanen når eksperiment kjører: "Eksperiment aktiv: Tester kortere artikler — 8 av 14 dager"
- Rapport: I Resultater-fanen etter eksperimentperioden

### Bildeforhåndsvisning og -kontroll

**Før generering: Vis planlagt bildestil**
- Når en artikkel er "Klar" (godkjent, før generering), vis forhåndsvisning av:
  - Valgt motiv-kategori (strand, mat, natur, etc.)
  - Planlagt belysning og komposisjon
  - Kilde-preferanse (Pexels stock vs. AI-generert)
- Bruker kan justere disse FØR artikkelen genereres
- Implementeres som et lite panel på artikkelkortet i Kanban-visningen

**Etter generering: Enkel bildebytte**
- I preview/review-fasen: Vis alle bilder med "Regenerer" og "Bytt kilde" (stock ↔ AI) knapper
- Logg bildevalg for å forbedre fremtidige valg (eksisterende image log i DriftDashboard)

### Filer som endres
- Ny tabell: `content_experiments` i shared/schema
- Nytt backend: `server/routes/content-experiments.ts` — CRUD + baseline/resultat-beregning
- Ny scheduler-jobb: Sjekk eksperimenter som har utløpt, generer rapport
- `client/src/components/admin/PipelineResultsTab.tsx` — Eksperiment-oppretting + rapport
- `client/src/components/admin/AutopilotSeksjon.tsx` — Eksperiment-banner
- `client/src/components/ContentPipeline.tsx` — Bildeforhåndsvisning på artikkelkort
- `server/image-pipeline.ts` — Ny funksjon: `previewImagePlan()` som returnerer planlagt motiv/stil uten å generere
- `server/routes/content-review.ts` — Bildebytte-endepunkt

### Eksisterende funksjoner som bevares
- All eksisterende bildegenerering (Pexels, DALL-E, branded assets)
- Art director-logikk (motifvalg, diversitetskontroll, stil-direktiv)
- Image log i DriftDashboard
- Content review med seksjon-for-seksjon feedback
- Auto-tuning og cold start-strategi

---

## Rekkefølge og avhengigheter
- **Oppgave 1** må ferdigstilles først — den legger grunnlaget med Kanban-visningen, resultat-fanen, og samlet instruksjonspanel
- **Oppgave 2** bygger på Oppgave 1 — eksperimenter opprettes fra resultat-fanen, bildeforhåndsvisning vises i Kanban-kortene

## Risiko og avbøtende tiltak
- **Risiko**: ContentPipeline.tsx er en stor fil (~2500 linjer). Refaktorering kan introdusere regresjoner.
  - **Avbøtende**: Alle eksisterende funksjoner beholdes i samme komponent. Kanban-boardet er en ny komponent som wrapper eksisterende logikk.
- **Risiko**: To datasystemer (Proposals + PlanItems) kan gi inkonsistent data i samlet visning.
  - **Avbøtende**: Nytt unified-status-endepunkt normaliserer data fra begge systemer til felles format.
