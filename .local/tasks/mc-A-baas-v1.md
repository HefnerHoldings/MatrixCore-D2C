# BaaS V1 — OAuth + GraphQL + Realtime

## What & Why
Bygger på BaaS MVP og legger til de tre store stykkene som mangler: OAuth 2.0 for tredjeparts-apper, GraphQL-endpoint for fleksible queries, og WebSocket/SSE for sanntid. Dette gjør plattformen kompatibel med moderne app-økosystemer.

## Done looks like
- OAuth 2.0 Authorization Code + PKCE for offentlige klienter, Client Credentials for server-til-server
- Token-introspection-endpoint og refresh-token-rotation
- Tenant-eier kan se og revokere tilkoblede apper
- GraphQL-endpoint på `/api/v1/graphql` med persisted queries og query-kompleksitet-cap
- Schema auto-generert fra Drizzle + Zod-kontrakter, DataLoader hindrer N+1
- WebSocket på `/api/v1/realtime` med kanaler (orders, inventory, notifications, fraud)
- SSE-fallback for klienter som ikke kjører WS
- Cross-process via Postgres LISTEN/NOTIFY

## Out of scope
- Egen IdP-implementasjon (vurderer fortsatt vs Auth0/Clerk/WorkOS)
- Subscriptions i GraphQL (kommer når WS er stabil)

## Steps
1. **OAuth 2.0** — Opprett `oauth_clients`, `oauth_authorizations`, `oauth_tokens`. Authorization Code + PKCE-flow. Client Credentials. Refresh token rotation. Token-introspection-endpoint.
2. **OAuth admin-UI** — Tenant-eier-side for tilkoblede apper, scopes, secret-rotasjon, revokering.
3. **GraphQL-schema + resolvere** — Schema-generator fra Drizzle + Zod. Resolvere som gjenbruker eksisterende services. DataLoader-pattern. Query-kompleksitet + cost-analyse.
4. **GraphQL persisted queries** — Compile + cache persisted queries pr klient. Reject ad-hoc queries i produksjon.
5. **WebSocket + SSE realtime** — `/api/v1/realtime` (WS) med kanaler. SSE-fallback. Auth via API-key eller OAuth-token. Cross-process broadcast via Postgres NOTIFY.

## Relevant files
- `docs/utvidelser/A-baas.md`
- `server/api-public/`
- `server/services/`
- `client/src/pages/admin/utvikler/`
- `shared/schema/`
