# AI-pulsen / Insights-motor (Bolk 6)

## What & Why
PulseToppen-blokk 1C ("AI-pulsen") er i dag en visuell placeholder ("Bygges som bolk 6"). Den er tenkt å vise daglige AI-genererte anbefalinger basert på salg, kampanjer, drift og innhold — én anbefaling per dag som kjøpmannen kan handle på direkte fra dashboardet. Dette er den siste store delen av Pulse-toppen og krever en ny Insights-motor på server-siden.

## Done looks like
- AI-pulsen viser én konkret, handlingsrettet anbefaling per dag (eks: "Lager på X er kritisk lavt — bestill i dag", "ROAS på Meta-kampanje Y faller — pause eller juster").
- Anbefalinger genereres ut fra reelle datasignaler (lager, ROAS, konvertering, churn-risiko, content-gaps) — ikke statisk regelmotor alene, men kombinert med LLM for naturlig formulering.
- Hver anbefaling har en primær-handling (knapp som åpner riktig hub/side) og en "Hopp over"-handling.
- Anbefalinger logges i Marketing Knowledge Base for å unngå repetisjon og for læring over tid.
- Anbefalinger respekterer Brandbook-tonen.

## Out of scope
- Helt autonom utførelse av anbefalinger (admin må alltid klikke handling).
- Multi-step Insights-saker — kun enkle, ett-trinns anbefalinger i v1.
- Personalisering per admin-bruker (kun per front).

## Steps
1. **Datasignal-katalog** — Definér hvilke signaler motoren skal lytte til (lager-terskler, ROAS-fall, konvertering-fall, churn, content-gap, integrasjons-feil) og hvilke trigger-grenser som gjelder.
2. **Server-side Insights-motor** — Bygg ny tjeneste som regelmessig (cron eller on-demand) kjører gjennom signal-katalogen, scorer kandidater, og genererer LLM-formulert anbefaling per topp-kandidat.
3. **API + caching** — Endepunkt som returnerer dagens anbefaling for aktiv front; cache slik at LLM ikke kjøres per request.
4. **Wire opp i PulseToppen** — Bytt placeholder med ekte data, primær-handling-knapp som dyplenker til riktig hub.
5. **Logg + læring** — Lagre vist/avvist/handlet i Marketing Knowledge Base for senere kvalitetsmåling.

## Relevant files
- `client/src/pages/admin/_shell/_PulseToppen.tsx:430-450`
- `server/kaptein-context.ts`
- `server/services/analytics-service.ts`
- `shared/schema/intelligence.ts`
- `server/routes/admin/`
