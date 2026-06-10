# Modul A — BaaS fullføres

## What & Why
Kategori A (Backend-as-a-Service) har MVP-1 levert (#2438 — public REST, API-nøkler, scopes, rate-limit, idempotency, audit). Gjenstående bygger ut BaaS-laget til full produksjons-bredde slik at eksterne klienter (mobil/POS/kiosk/tredjeparts-apper) kan integrere på samme grunnlag som vårt eget admin-UI. Trengs også som grunnmur for B, H, I og M.

## Done looks like
- Tredjeparts-app kan abonnere på utgående events fra tenanten (ordre opprettet, lager-endring, ticket åpnet) via webhooks de selv registrerer, med HMAC-signering og retry-policy.
- Tenanter kan koble seg på sanntids-feed (WebSocket eller SSE) for ordre/lager/push uten å polle.
- Tredjeparts-apper kan godkjennes via OAuth 2.0 authorization-code-flow med scopes-samtykke fra tenanten, ikke bare statiske API-nøkler.
- GraphQL-endepunkt over samme ressurser som REST, slik at klienter kan velge én roundtrip i stedet for mange.
- Modul-kortet på `/admin/matrixcore/moduler` viser status "Levert" for A.

## Out of scope
- Endre eksisterende REST-laget eller bryte bakoverkompatibilitet med dagens API-nøkler.
- Markedsføringsside / public dev-portal (eget løft).

## Steps
1. **Utgående webhook-abonnement** — La tenanter registrere webhook-URL-er pr. event-type, lagre subscriptions i ny tabell, signer payloads med HMAC, retry med eksponentiell backoff og dead-letter-kø synlig i admin.
2. **Sanntids-feed** — SSE-endepunkt under public-laget som streamer events scopet pr. tenant + API-nøkkel-scopes; gjenbruk Postgres LISTEN/NOTIFY-broen som allerede driver `paymentEventBus`.
3. **OAuth 2.0 for tredjeparts-apper** — Authorization-code + PKCE-flyt med scope-samtykke-UI, refresh-tokens, token-revocation. Tenant-admin ser hvilke apper som er autorisert.
4. **GraphQL-laget** — Eksponer eksisterende public REST-ressurser som GraphQL-skjema bak samme API-nøkkel/OAuth-autentisering, med samme rate-limit og audit-logg.
5. **Oppdater modul-katalogen** — Sett status "Levert" og oppdater leverteFeatures/gjenstaar.

## Relevant files
- `server/api-public/`
- `docs/utvidelser/A-baas.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
- `docs/architecture/18-front-backend-integration.md`
