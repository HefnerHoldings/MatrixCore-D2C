# Rapportverkstedet — AI-genererte tilpassede rapporter

## What & Why
En ny seksjon i admin-panelet der admin skriver en forespørsel på naturlig språk — f.eks. "Lag en ukentlig salgsrapport med trender" eller "Konkurranseanalyse av betakaroten-markedet" — og en AI-agent autonomt samler data, søker på nettet, analyserer, og genererer en visuell rapport med diagrammer, tabeller, KPI-kort og skriftlig analyse. Rapporten lagres og kan oppdateres, deles eller eksporteres.

Dette gir Ditt Produkt en unik fordel: i stedet for å bruke separate BI-verktøy (Whatagraph, Domo, ThoughtSpot) har admin en innebygd AI-analytiker som kjenner hele virksomheten og kan kombinere interne data med markedsresearch i sanntid.

## How it works — Teknisk arkitektur

### Brukerflyt
1. Admin navigerer til "Rapporter" i admin-panelet
2. Ser en liste over tidligere rapporter + en "Ny rapport"-knapp
3. Skriver en forespørsel: "Analyser kundefrafall siste 3 måneder — hvem slutter, hvorfor, og hva kan vi gjøre?"
4. AI-agenten starter arbeidet — admin ser en live-feed med:
   - Hvilke verktøy som kjøres (henter ordrer... analyserer kunder... søker nettet...)
   - Seksjoner som bygges progressivt (som en streamer)
5. Ferdig rapport vises som et rikt dokument med diagrammer, tabeller og tekst
6. Admin kan: lagre, oppdatere ("legg til forrige ukes tall"), eller starte ny

### Backend — AI Agent med Tool Use
**Endpoint:** `POST /api/admin/reports/generate` (streaming SSE)

AI-agenten bruker Claude (Anthropic) med tool-calling i en multi-turn loop:

**Fase 1 — Planlegging:**
AI-en mottar brukerens forespørsel og lager en intern plan: hvilke datakilder trengs, hvilke analyser skal kjøres, og hvilken struktur rapporten skal ha.

**Fase 2 — Datainnsamling (tool calls):**
AI-en kaller verktøy for å hente data. Verktøyene er basert på eksisterende Orb/Command-tools, utvidet med rapport-spesifikke varianter:

- `report_get_kpis` — Henter KPIer for en gitt periode (omsetning, ordrer, konvertering, etc.)
- `report_get_orders` — Henter ordredata gruppert etter status, periode, eller kunde
- `report_get_customers` — Henter kundesegmenter (RFM, churn-risk, CLV)
- `report_get_traffic` — Trafikkdata (sessjoner, kilder, bounce rate, trender)
- `report_get_funnel` — Konverteringstunnel med drop-off-rater
- `report_get_content_performance` — Artikkelytelse (visninger, konverteringer, SEO-score)
- `report_get_ad_performance` — Annonsekampanjer (spend, ROAS, CPA per plattform)
- `report_get_gsc_data` — Google Search Console-data (søkeord, posisjoner, klikk)
- `report_web_research` — Søk på nettet for markedsdata, konkurrentinfo, trender
- `report_get_customer_intelligence` — Churn-analyse, segmentering, gjenkjøpsrater

**Fase 3 — Rapportgenerering (structured output):**
AI-en genererer rapporten som en JSON-struktur med "blokker" — hver blokk er en seksjon av rapporten:

```
Block types:
- "heading"    — Overskrift (h1, h2, h3)
- "text"       — Skriftlig analyse/forklaring (markdown)
- "kpi_row"    — Rad med KPI-kort (verdi, endring, ikon)
- "line_chart" — Linjediagram med datapunkter
- "bar_chart"  — Stolpediagram
- "pie_chart"  — Kakediagram
- "table"      — Tabell med kolonner og rader
- "callout"    — Fremhevet innsikt/anbefaling (info/warning/success)
- "action"     — Handlingspunkt med "Utfør"-knapp
```

### Frontend — Block Renderer
En React-komponent som tar inn blokk-arrayet og rendrer hver blokk med riktig komponent:

- `heading` → Styled overskrift med riktig nivå
- `kpi_row` → Rad med KPI-kort (gjenbruker eksisterende KPICard-pattern)
- `line_chart` / `bar_chart` / `pie_chart` → Recharts-komponenter med admin-fargepaletten
- `table` → Sortérbar tabell med stone-tema
- `text` → Markdown-rendret tekst med react-markdown
- `callout` → Fargekodet boks (gull for innsikt, rød for advarsel, grønn for suksess)
- `action` → Knapp som kaller en API-handling (f.eks. "Aktiver kampanje", "Planlegg artikkel")

### Streaming
Rapporten streames via Server-Sent Events (SSE). Hver gang AI-en fullfører en blokk, sendes den til frontend som en SSE-event. Frontend appender blokken og rendrer den umiddelbart — brukeren ser rapporten bygges i sanntid.

Verktøybruk sendes som egne SSE-events ("tool_start", "tool_result") slik at brukeren ser hva AI-en gjør.

### Database — Lagring
Rapporter lagres i en ny `reports`-tabell:
- id, title, prompt (brukerens forespørsel), blocks (JSONB — blokkene), status, createdAt, updatedAt
- Brukeren kan gå tilbake til gamle rapporter og se dem igjen
- "Oppdater rapport" regenererer med ferske data

## Done looks like
- Ny "Rapporter"-fane i admin-navigasjonen under Analyse-seksjonen
- "Ny rapport"-side med et tekstfelt der admin skriver hva de vil ha
- Live-visning av rapportgenerering med verktøy-indikatorer og progressiv blokkrendering
- Ferdig rapport med KPI-kort, diagrammer, tabeller og skriftlig analyse — alt med ekte data
- Rapportliste som viser tidligere genererte rapporter med tittel, dato og forespørsel
- Mulighet til å oppdatere en eksisterende rapport med ferske data
- Design matcher admin-panelet: mørkt stone-tema, gull-aksenter, flat design

## Out of scope
- PDF-eksport av rapporter (kan legges til senere)
- Deling av rapporter med eksterne parter
- Automatisk planlagte rapporter (cron-basert)
- Redigering av individuelle blokker etter generering
- Sammenligning av to rapporter side-ved-side

## Tasks
1. **Database og API-grunnlag** — Opprette reports-tabell (id, title, prompt, blocks JSONB, status, created_at, updated_at). Legge til CRUD-endepunkter: POST /generate (SSE), GET /list, GET /:id, POST /:id/refresh, DELETE /:id.

2. **Rapport-verktøy (tool definitions)** — Definere 10 rapport-spesifikke verktøy som wrapper rundt eksisterende datakilder (KPIer, ordrer, kunder, trafikk, funnel, innhold, annonser, GSC, web-research, kundeintellekt). Hvert verktøy returnerer strukturert JSON som AI-en kan bruke i rapporten.

3. **AI Agent med streaming** — Bygge rapport-agenten som tar inn brukerens prompt, planlegger rapporten, kaller verktøy, og genererer blokk-basert output. Streame via SSE med tool_start/tool_result/block events. Multi-turn loop (maks 10 iterasjoner) for å håndtere alle tool calls før endelig rapport.

4. **Block Renderer frontend** — Bygge React-komponenten som rendrer blokk-arrayet: heading, text (markdown), kpi_row, line_chart, bar_chart, pie_chart, table, callout, og action-blokker. Alle med admin-fargepalett og responsive layout.

5. **Rapporter-side i admin** — Bygge selve siden med rapportliste, "Ny rapport"-dialog, live-generering med verktøy-feed, og rapportvisning. Registrere som ny fane i admin-navigasjonen under Analyse.

6. **Oppdater-funksjon** — Legge til "Oppdater rapport"-knapp som regenererer med ferske data men beholder samme prompt og tittel.

## Relevant files
- `server/orb-tools.ts`
- `server/command-tools.ts`
- `server/routes/orb.ts`
- `server/web-search-helper.ts`
- `server/marketing-strategist.ts`
- `client/src/components/admin/dashboard-charts.tsx`
- `client/src/components/admin/shared/KPICard.tsx`
- `client/src/components/admin/AdvancedAnalyticsTab.tsx`
- `client/src/pages/admin/index.tsx`
- `shared/schema/system.ts`
- `server/storage/system.ts`
- `server/anthropic.ts`
