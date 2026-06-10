# Fix admin runtime bugs

## What & Why
Tre uavhengige runtime-feil ble eksponert etter siste merges. De krasjer enkeltkomponenter eller endepunkter i admin og mockup-sandbox uten å ta ned hele appen, men de blokkerer reell bruk av berørte funksjoner.

## Done looks like
- Admin-hjem laster uten "Invalid hook call" på TilfredshetWidget; widget viser data normalt.
- `GET /api/analytics/attribution` returnerer 200 med gyldig data i stedet for 500 "visitor_id is ambiguous".
- AdCreativeStudio-mockup i sandbox rendrer uten å krasje på `(v.ctr ?? 0).toFixed(1)` når `ctr` er en streng eller annet ikke-nummer.

## Out of scope
- Andre pre-eksisterende bugs (server-tester, i18n-cleanup) — egne oppgaver.
- Refaktorering av analytics-tjenesten utover den ambiguøse kolonnen.

## Steps
1. **TilfredshetWidget hook-feil** — Diagnostiser hvorfor React-hooks kalles utenfor komponenten (sannsynligvis dobbel React-instans pga sandbox-import eller feil bruk av hook). Fiks ved å sikre én React-instans (deduplisering i Vite-config eller flytte hook-kall internt).
2. **Attribusjon SQL ambiguity** — Kvalifiser `visitor_id` med riktig tabellalias i sub-querien som joiner `sessions` mot `visitor_counts`.
3. **AdCreativeStudio toFixed** — Caste `v.ctr` til Number før `.toFixed()` (eller bruk en hjelpefunksjon som tåler string/null/undefined).
4. **Verifiser** — Last admin-hjem, kall attribusjons-endepunktet, åpne AdCreativeStudio-preview i mockup-sandbox; alle tre skal være feilfrie.

## Relevant files
- `client/src/pages/admin/_shell/HjemskjermRouter.tsx:497-589`
- `server/services/analytics-service.ts:880-900`
- `server/routes/analytics.ts:600-615`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AdCreativeStudio.tsx:265-275`
