# Fix failing server tests

## What & Why
Åtte server-tester i `bash scripts/run-tests.sh` feiler etter siste merges. Symptomene tyder på at en delt e-post/SMS-stub eller dispatcher-state lekker mellom tester (faktura-påminnelser sender 5 i stedet for 1, withdrawals sender 0 i stedet for 1, SMS-dispatcher returnerer `blocked_dev` i stedet for `failed`, kustom webhook lager 2 events i stedet for 1). Trolig henger det sammen med nylig `BLOCK_OUTBOUND_COMMS=true` og e-post-blokkering i dev/test.

## Done looks like
- `bash scripts/run-tests.sh` fullfører server-suiten med 0 feil.
- Ingen ny test-isolasjons-svikt: hver test ser kun sine egne sendte e-poster/SMS.
- Storefront-suiten (`test-storefront`) fortsetter å passere som før.

## Out of scope
- Frontend-tester (allerede grønne).
- i18n-lint-step (egen oppgave).
- Funksjonelle endringer i dispatcherne — bare test-isolasjon og evt. korrekt håndtering av `BLOCK_OUTBOUND_COMMS` i tester.

## Steps
1. **Diagnostiser fellesnevner** — Kjør hver feilende test isolert og sammen, for å bekrefte om feilen er state-lekkasje (sannsynlig) eller `BLOCK_OUTBOUND_COMMS`-relatert (SMS `blocked_dev`-meldingen peker på dette).
2. **Fiks dispatcher-stub-isolasjon** — Sørg for at e-post-/SMS-stubs nullstilles mellom tester, eller at `BLOCK_OUTBOUND_COMMS` overstyres lokalt i tester som forventer faktisk send.
3. **Fiks kustom webhook-test** — Verifiser at `payment_events`-tabellen ryddes mellom hver assertion, eller bruk et per-test front-id.
4. **Re-kjør hele server-suiten** — Skal være grønn end-to-end.

## Relevant files
- `server/jobs/invoice-reminders.test.ts:60-220`
- `server/jobs/retry-policy.integration.test.ts:60-540`
- `server/routes/admin-home.integration.test.ts:240-260`
- `server/routes/withdrawals-admin.refund-currency.integration.test.ts:280-380`
- `server/scheduler/automation-runners.integration.test.ts:200-480`
- `server/services/payments/kustom-webhook-signature.integration.test.ts:260-310`
- `server/services/sms/dispatcher.test.ts:250-280`
- `scripts/run-tests.sh`
