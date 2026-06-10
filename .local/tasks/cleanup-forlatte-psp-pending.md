# Cleanup av Forlatte PSP-Pending Ordre

## What & Why
Når en kunde starter checkout og blir sendt til Vipps/Klarna/Stripe, opprettes ordren i DB med `status='pending'` og `payment_status='psp_pending'`. Hvis kunden lukker PSP-vinduet uten å fullføre, blir ordren liggende slik for alltid — det finnes ingen scheduler-jobb som rydder opp.

Konsekvensen er at:
- Ordrelister og rapporter forurenses av "fantom-ordre" som aldri ble fullført.
- Når lager-decrement (separat oppgave) er på plass og eventuelt brukes som reservasjon, vil disse blokkere lager unødig.
- Fraud-engine får skjeve velocity-tall fordi forlatte forsøk teller med.

`processAbandonedCarts`-jobben rydder *handlekurver* (før ordre opprettes), men ikke ordre-rader.

## Done looks like
- Ordre som har stått i `status='pending'` og `payment_status='psp_pending'` lengre enn TTL (start på 30 minutter) settes automatisk til `status='cancelled'` med en grunnoppgaving som `"abandoned_psp_session"`.
- Jobben kjører periodisk (samme tick-mekanisme som `processAbandonedCartsJob`).
- Ingen falske kanselleringer: jobben sjekker også `payment_events` for å sikre at det ikke kom en sen webhook (race-beskyttelse).
- En kort log-linje per kjøring viser hvor mange ordre som ble ryddet.
- TTL er konfigurerbar via env (f.eks. `PSP_PENDING_TTL_MINUTES`), default 30.
- Eksisterende ordre som allerede står i `pending` over flere uker (jeg ser slike i DB) inkluderes i første rydde-kjøring.

## Out of scope
- Endringer i selve checkout-pipelinen.
- Sletting av rader (vi cancel-er, ikke deleter — bevarer audit-trail).
- E-post til kunde om at ordren ble kansellert (separat vurdering).
- Reservasjon av lager (egen oppgave — denne ryddejobben er prerequisite for trygg lager-reservasjon, men ikke avhengig av den).

## Steps
1. **Ny jobb-funksjon** — Legg til `processExpiredCheckouts()` i `ecommerce-jobs.ts` etter samme mønster som `processAbandonedCartsJob`. Selve logikken kan ligge i en ny modul som henter pending-ordre eldre enn TTL og oppdaterer dem.
2. **Race-beskyttelse** — Før kansellering, sjekk om det finnes en `payment_events`-rad for ordren med event-type som indikerer "betaling lyktes" (succeeded/captured/authorized). Hvis ja, hopp over kansellering og logg avvik.
3. **Registrer i scheduler-tick** — Inkluder den nye jobben i hovedtick-loopen i `server/scheduler/index.ts` med samme parallell-kjøring som de andre jobbene.
4. **Status-overgang og audit** — Sett `status='cancelled'`, `payment_status='psp_abandoned'` (eller tilsvarende), og legg til en notat/audit-rad slik at admin kan se hvorfor ordren ble kansellert.
5. **Engangs-cleanup** — Sørg for at jobben også fanger eksisterende gamle pending-ordre i første kjøring (ingen spesialbehandling nødvendig hvis logikken kun ser på alder).
6. **Verifisering** — Mot dev-DB: opprett en pending-ordre, vent forbi TTL (eller juster TTL midlertidig), bekreft at jobben kansellerer den.

## Relevant files
- `server/scheduler/ecommerce-jobs.ts:1-30,247-270`
- `server/scheduler/index.ts:1-200`
- `server/routes/checkout.ts`
- `server/services/checkout-pipeline.ts`
- `shared/schema/orders.ts`
