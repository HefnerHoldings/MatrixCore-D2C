# B2B kredittsjekk — ekte providere (Bisnode / Experian / Lindorff)

## What & Why
`server/services/b2b/credit.ts:39` returnerer en deterministisk fake score basert på siste 3 sifrene i org-nr (`stubCheck`). Linje 83 sier "Provider-integrasjoner er stubbet — kommende task implementerer faktiske API-kall". Det betyr at admin-UI viser "kredittsjekk OK" på et tall som er oppdiktet. Må kobles mot ekte providere før B2B-flyten kan gi reell kreditt-grense.

## Done looks like
- Minst én ekte provider er koblet inn (Bisnode anbefales — bredest dekning i Norden). Andre kan legges til senere.
- Når admin trykker "Kjør kredittsjekk" på en `business_account` brukes ekte API. Resultat (score, anbefalt grense, betalings-historikk-status) lagres i `b2b_credit_checks`-rad med provider, requested_at, raw_response.
- `evaluateCreditForOrder` bruker ekte score for å sette `creditLimitOre` og rangere risiko (hvitt/gult/rødt).
- Cache: kredittsjekk gjenbrukes i 30 dager (konfigurerbart) for å unngå unødvendige provider-kall.
- Stub-modus beholdes når provider-secrets mangler — returnerer status `not_configured` med tydelig melding i UI.
- Audit-logg: hver provider-kall logges med (user_id, business_account_id, provider, status, timestamp).

## Out of scope
- Privatpersoner-kredittsjekk (B2C) — egen task hvis ønsket
- Auto-justering av kredittgrense over tid (vurderes senere)

## Steps
1. **Provider-velger og config** — Schema for `b2b_credit_provider_config` (tenant_id, provider, is_default, credentials_secret_ref). Admin-UI for å velge aktiv provider og legge inn API-nøkler via secrets.
2. **Bisnode-adapter** — Implementer `server/services/b2b/credit-providers/bisnode.ts` mot Bisnode Credit API. Returnerer normalisert `CreditCheckResult { score, recommendedLimitOre, riskBand, paymentHistory, raw }`.
3. **Provider-interface + registry** — `CreditProvider`-interface i `server/services/b2b/credit-providers/index.ts`. Registry som velger aktiv provider pr. tenant. Stub-provider beholdes som default.
4. **Cache-tabell** — `b2b_credit_checks` (id, business_account_id, provider, score, recommended_limit_ore, raw_response_jsonb, requested_at, expires_at). Lookup i `runCreditCheck` returnerer cached resultat hvis ikke utløpt.
5. **Refactor `credit.ts`** — `runCreditCheck(businessAccountId)` bruker registry → provider → cache. `evaluateCreditForOrder` leser fra siste cache-rad. `stubCheck` flyttes inn som ren fallback-provider.
6. **Audit-logg** — Hver provider-kall logges via `admin_audit` (kind=`b2b_credit_check`).
7. **UI** — Utvid B2B-modulen med "Kjør kredittsjekk"-knapp, vis score, anbefalt grense, payment-historikk, last-checked-tidspunkt og hvilken provider som ble brukt. Manuell overstyring av kredittgrense beholdes (med audit).
8. **Experian / Lindorff** — Kun stub-skjelett i denne tasken; ekte adaptere er follow-up når kunder ber om dem.
9. **Tester** — Mock-provider-tester for cache, retry, fallback. Integrasjonstest mot Bisnode sandbox.
10. **Dokumentasjon** — `docs/architecture/b2b-credit.md` med provider-flyt, secrets, cache-policy. Gotcha i `replit.md`.

## Relevant files
- `server/services/b2b/credit.ts`
- `server/services/b2b/`
- `server/routes/admin-b2b.ts`
- `shared/schema/b2b.ts`
- `client/src/pages/admin/_shell/B2B.tsx`
- `replit.md`
