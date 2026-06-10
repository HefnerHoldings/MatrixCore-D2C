# BillingProviderAdapter + Subscription Event Ledger

## What & Why
Vi har én `BillingAdapter`-interface i `billing-adapter.ts` med kun `chargeRenewal()`, og webhook-handlers spredt per PSP uten felles sporing. For å bygge et AI Revenue OS som kan integrere med Stripe, Vipps, Klarna og fremtidig FastSpring/Paddle, trenger vi (1) et rikt, provider-agnostisk adapter-interface og (2) en sentralisert event ledger med dedupe, replay og audit på tvers av alle PSPs.

## Done looks like
- `BillingProviderAdapter`-interfacet er utvidet med metodene: `getSubscription()`, `listSubscriptions()`, `pauseSubscription()`, `resumeSubscription()`, `applyDiscount()`, `createPaymentUpdateLink()`, `listInvoices()`, `syncEntitlements()`. Eksisterende Stripe-, Vipps- og Klarna-adaptere implementerer disse metodene der det er støttet (noop for metoder som ikke er tilgjengelig).
- Ny `subscription_events`-tabell (event ledger): `id`, `provider`, `eventId`, `eventType`, `customerId`, `subscriptionId`, `tenantId`, `rawPayload` (jsonb), `normalizedPayload` (jsonb), `processedAt`, `dedupKey`, `retryCount`, `linkedActionId`. Alle PSP-webhook-handlers skriver til denne tabellen før de prosesserer.
- `/api/admin/webhooks/events`-endepunkt for å bla i event-loggen med filter på type/status/tid + manuell replay-knapp.
- Deduplication basert på `(provider, eventId)` — duplikater avvises stille med `dedupKey`-sjekk.
- Replay: `POST /api/admin/webhooks/events/:id/replay` gjenprøver processingen av en hendelse.
- Admin-UI: enkel event-log-visning under Drift → Webhooks med filter og replay-knapp.

## Out of scope
- FastSpring-connector (egne fremtidige tasks).
- Paddle/Chargebee-connector.
- Full GraphQL/REST public API (posisjonerings-fase 2).

## Steps
1. **Utvid BillingProviderAdapter-interface** — legg til metoder i `billing-adapter.ts`; implementer stubs i Stripe-, Vipps-, Klarna-adaptere; sikre at eksisterende `chargeRenewal`-flyten ikke brytes.
2. **Schema** — ny `subscription_events`-tabell; db:push.
3. **Koble webhook-handlers** — la Stripe-, Vipps- og Klarna-webhook-handlers skrive normaliserte hendelser til `subscription_events` som første steg, med dedupe-sjekk.
4. **Replay-endepunkt** — `POST /api/admin/webhooks/events/:id/replay` gjenprøver normalisert handling.
5. **Admin event-log UI** — tabell under Drift → Webhooks med filter (type, status, tid), JSON-payload-visning og replay-knapp.

## Relevant files
- `server/services/billing-adapter.ts`
- `server/services/payments/stripe-adapter.ts`
- `server/services/payments/stripe-webhook-handler.ts`
- `server/services/payments/vipps-billing-adapter.ts`
- `server/services/payments/vipps-webhook-handler.ts`
- `server/services/payments/klarna-adapter.ts`
- `server/services/payments/klarna-webhook-handler.ts`
- `server/services/payments/webhook-idempotency.ts`
- `shared/schema/membership.ts`
