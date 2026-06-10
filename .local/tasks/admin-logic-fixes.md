# Admin logikkfeil og uferdige funksjoner

## What & Why
Flere admin-seksjoner har logiske problemer som påvirker brukervennligheten:
- Dashboard viser to KPI-mål (seo_score, repeat_rate) som alltid er 0
- Autopilot har to faner (Oversikt og Kø & Status) som viser nøyaktig samme innhold
- Innholdskalenderen utelater utkast og artikler til gjennomgang
- LLM-kostnadsestimering i ContentPipeline er hardkodet og unøyaktig
- InnholdTab bruker `fetch()` i stedet for prosjektets `apiRequest`-hjelper
- Audit-loggen viser avkortede UUID-er i stedet for brukernavn

## Done looks like
- Dashboard KPI-mål for SEO-score beregnes fra faktisk artikkeldata (gjennomsnittlig seoScore fra publiserte artikler)
- Dashboard KPI-mål for gjenkjøpsrate beregnes fra faktisk kundedata (andel kunder med mer enn 1 ordre)
- Autopilot "Kø & Status"-fanen viser en dedikert køvisning (filtrert på status pending/processing) i stedet for å duplisere Pipeline-oversikten
- Innholdskalenderen viser også utkast (med annen farge/stil) og artikler til gjennomgang, slik at det fungerer som et planleggingsverktøy
- LLM-kostnadsestimering bruker reelle modellpriser fra pipeline-innstillingene eller en konfigurert tabell
- InnholdTab bruker apiRequest i stedet for direkte fetch
- Audit-loggen slår opp og viser faktiske brukernavn (via en join eller lookup)

## Out of scope
- Redesign av dashboard-layouten
- Nye KPI-typer eller mål-kategorier
- Backend-endringer i innholdsproduksjonen
- Visuelle/designendringer (håndteres i designregel-oppgaven)

## Tasks
1. **Fiks hardkodede Dashboard-mål** — Beregn seo_score fra gjennomsnittlig seoScore på publiserte artikler (allerede tilgjengelig i DB). Beregn repeat_rate som prosent av kunder med totalOrders > 1.
2. **Separer Autopilot-faner** — Gi "Kø & Status" sin egen visning som filtrerer ContentPipeline-elementer etter status (pending, processing, failed) med handlingsknapper.
3. **Utvid innholdskalenderen** — Vis utkast og artikler til gjennomgang i kalenderen med distinkt visuell stil (dashed border for utkast, gul markering for gjennomgang).
4. **Fiks LLM-kostnad** — Les modellpriser fra pipeline-innstillingene eller en oppslagstabell i stedet for hardkodet verdi.
5. **Fiks InnholdTab API-kall** — Erstatt direkte `fetch("/api/categories")` med `apiRequest("GET", "/api/categories")`.
6. **Fiks audit-logg brukernavn** — Legg til et join eller lookup i `/api/admin/audit-logs`-endepunktet som returnerer brukernavn i stedet for bare UUID.

## Relevant files
- `client/src/components/admin/DashboardTab.tsx:428-450`
- `client/src/components/admin/AutopilotSeksjon.tsx:147-153`
- `client/src/components/admin/ContentCalendar.tsx:105`
- `client/src/components/admin/ContentPipeline.tsx:308`
- `client/src/components/admin/InnholdTab.tsx:57`
- `client/src/components/admin/AuditLogTab.tsx`
- `server/routes/admin-settings.ts`
