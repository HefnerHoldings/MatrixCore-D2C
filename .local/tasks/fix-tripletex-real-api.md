# Tripletex-konnektor — ekte API-integrasjon

## What & Why
`server/services/accounting/connectors/tripletex.ts` har metoder for `pushJournal`, `syncCustomer`, `attachVoucherFile` osv., men gjør ingen faktiske HTTP-kall — den logger bare payloaden. Det betyr at "regnskap-eksport" ser ut til å virke i admin, men ingenting havner i Tripletex. Må gjøres ekte før vi kan stole på regnskaps-flyten.

## Done looks like
- Bilag fra MatrixCORE blir bokført i Tripletex (verifisert i Tripletex-grensesnittet)
- Kunder synkroniseres til Tripletex' kontaktregister
- Vedlegg (faktura-PDF, kvitteringer) lastes opp som voucher-file
- Feil fra Tripletex (4xx/5xx) logges i `automation_runs` med tydelig årsak; transient feil (5xx, 429) re-tries med backoff
- Admin-side for regnskaps-konnektor viser "Tilkoblet" / "Ikke tilkoblet" og siste vellykket synk-tidspunkt
- Stub-modus beholdes som fallback når env mangler (samme mønster som PostNord/Bring)

## Out of scope
- Andre regnskapssystemer (PowerOffice, Visma, Fiken) — beholdes som stubs i `connectors/stubs.ts`
- Ny chart of accounts-mapping — bruker eksisterende NS 4102

## Steps
1. **Auth-flyt** — Implementer Tripletex session-token-auth (consumer token + employee token → temporary session token). Cache token i memory med expiry. Refresh ved 401.
2. **Endepunkt-implementasjon** — Bytt logge-stubene i `pushJournal`, `syncCustomer`, `attachVoucherFile` med ekte `fetch`-kall mot `https://tripletex.no/v2/...`. Map MatrixCORE-payload til Tripletex sitt API-format (voucher, posting, customer).
3. **Idempotens** — Bruk `external_id`-felter i Tripletex slik at retry ikke dobbel-bokfører. Lokal `accounting_sync_log`-tabell med (kind, ref, tripletex_id, synced_at) for å hindre dobbel-sending.
4. **Feilhåndtering** — Wrap kallene i retry med eksponentiell backoff for 5xx/429. 4xx logges som permanent feil i `automation_runs`. Webhook-callback fra Tripletex er ikke standard — vi poller status der nødvendig.
5. **Secrets** — Be om `TRIPLETEX_CONSUMER_TOKEN` og `TRIPLETEX_EMPLOYEE_TOKEN` via environment-secrets-skill. Stub-modus aktiveres når disse mangler.
6. **Admin-status-side** — Utvid `client/src/pages/admin/_shell/RegnskapsKonnektor.tsx` med tilkoblings-status, siste synk pr. type (bilag/kunde/vedlegg), feilrate.
7. **Tester** — Integrasjonstest med mock Tripletex-server (msw eller fetch-mock) som verifiserer payload-struktur og idempotens.
8. **Dokumentasjon** — Oppdater `docs/architecture/06-accounting.md` med Tripletex-flyten, secrets, og hva stub-modus dekker.

## Relevant files
- `server/services/accounting/connectors/tripletex.ts`
- `server/services/accounting/connectors/stubs.ts`
- `server/services/accounting/`
- `server/routes/accounting-reports.ts`
- `client/src/pages/admin/_shell/RegnskapsKonnektor.tsx`
- `docs/architecture/06-accounting.md`
- `replit.md`
