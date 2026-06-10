# OAuth 2.0 + tenant-webhook-abonnement (BaaS A)

## What & Why
Lukker de to siste gap-ene i modul A (BaaS) som blokkerer eksterne integrasjoner:
- **OAuth 2.0 authorization-code-flow** så tredjeparts-apper (vår egen WP-plugin, kommende mobil-apper, partner-integrasjoner) kan be om delegert tilgang til en tenants data uten at admin må klippe og lime consumer-keys.
- **Utgående webhook-abonnement per tenant** så tenanten selv kan abonnere på sine egne domene-events (`order.created`, `inventory.low`, `cart.abandoned`, `customer.merged`, osv.) og dytte dem til egne systemer.

Disse to er forutsetninger for WP-plugin (A3) og drop-in-bundle (A4).

## Done looks like
- Tredjeparts-app kan registreres i admin og få client_id/client_secret
- Bruker går gjennom standard OAuth-consent-skjerm og samtykker til scopes
- App får refresh-token + tidsbegrenset access-token
- Tenant-admin kan opprette webhook-endepunkt med scope-filter (event-typer, HMAC-secret, retry-policy)
- Levering har eksponentiell backoff, dead-letter-kø, og er synlig i admin med leveranse-logg
- Audit-logg for både OAuth-grants og webhook-leveranser

## Out of scope
- Selvbetjent app-publisering i app-marketplace (modul N har egen task)
- GraphQL og SSE-feeden (egen oppfølging)
- Migrering av eksisterende statiske API-nøkler — coexist

## Steps
1. **OAuth 2.0 authorization-server** — Registrer apper, generer client_id/secret, implementer `/oauth/authorize` + `/oauth/token` med PKCE-støtte, scope-validering mot eksisterende API-nøkkel-scopes.
2. **Refresh-token-rotasjon og revocation** — Token-tabell med expiry, refresh-flow, `/oauth/revoke`-endepunkt, audit-logg per grant.
3. **Consent-skjerm i admin** — UI som viser hvilke scopes app-en ber om, hvilke ressurser den får tilgang til, og lar bruker samtykke eller avvise.
4. **Webhook-subscription-modell** — Ny tabell `tenant_webhook_subscriptions` (event-types, target-url, hmac-secret, aktiv-flagg). Admin-UI for CRUD.
5. **Event-bus → webhook-dispatcher** — Kobler eksisterende interne event-emittere (orders, inventory, cart, customer) til dispatcher med batch, retry og dead-letter.
6. **Leveranse-logg + replay** — Tabell `webhook_deliveries` med status, response-code, body, retry-count. UI-knapp for "send på nytt".
7. **Public API-dokumentasjon** — Oppdater `server/api-public/`-docs med OAuth-flow og webhook-event-katalog.

## Relevant files
- `server/api-public/`
- `server/services/api-keys.ts`
- `shared/schema/multi-tenant.ts`
- `docs/utvidelser/A-baas.md`
