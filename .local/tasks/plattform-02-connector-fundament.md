# Connector-fundament: BaseConnector, SecretStore, webhook-ingestor

## What & Why
Hver gang vi vil koble på en ny tredjepart (Shopify, Klaviyo, HubSpot, Slack, Notion, Shipmondo, DocuSign) må en utvikler skrive ny kode for autentisering, secret-håndtering og webhook-mottak. AccountingConnector og PaymentProvider er allerede gode mønstre men brukes bare i sin vertikal. Denne bolken løfter mønsteret til en universell "BaseConnector" som hele plattformen kan stå på, samler alle API-nøkler i én kryptert SecretStore, og gjør slik at nye webhook-leverandører kan kobles på i admin-UIet uten ny kode. Dette er fundamentet for "top-layer connect"-visjonen.

## Done looks like
- Én ny side "Integrasjoner" under Koblinger viser alle tilgjengelige connector-typer (regnskap, betaling, mail, SMS, CRM, frakt, e-post-marketing, varsler, data) som installerbare moduler
- Klikk på en connector åpner en konfigurasjons-form som leses fra connectorens egen feltdefinisjon (ingen hardkodet form per provider)
- API-nøkler og hemmeligheter lagres i én kryptert SecretStore (felt-kryptering med master-key i env), ikke i klartekst i provider-spesifikke tabeller
- Eksisterende AccountingConnector- og PaymentProvider-implementasjoner er refaktorert til å arve fra BaseConnector og hente secrets fra SecretStore (uten funksjons-endring for brukeren)
- En generisk webhook-mottaker `/api/webhooks/:connectorKind/:connectorId` ruter alle innkommende calls til riktig connectors verifiserings-funksjon — ingen ny route trengs per provider
- Admin kan koble innkommende webhook-felt til vår interne event-modell via en visuell mapping-editor (JSONPath-uttrykk → vår event-type)
- Webhook-mottaker har felles retry-kø og dead-letter-logg
- Audit-logg viser hver gang en connector installeres, oppdateres, fjernes, eller en hemmelighet roteres

## Out of scope
- Konkrete nye connectors (Shopify, HubSpot osv.) — dekkes i egen connector-utvidelses-bolk
- Visuell workflow-builder som kombinerer connectors — egen bolk
- Embedded-iPaaS-modus der sluttkundene kobler sine egne connectors — egen bolk

## Steps
1. **Datamodell** — Nye tabeller `connectors_installed` (front_id, kind, provider, status, config), `connector_secrets` (connector_id, key, encrypted_value, last_rotated_at), `webhook_mappings` (connector_id, source_path, target_event, transform), `webhook_inbox` (raw payload, status, retries) og `connector_audit_log`.
2. **SecretStore-tjeneste** — Felt-kryptering med master-key fra env (AES-256-GCM). API: `getSecret(connectorId, key)`, `setSecret`, `rotateSecret`, `listSecretsForConnector` (returnerer aldri klartekst-verdier i listing).
3. **BaseConnector-interface** — Definer interface med `kind`, `provider`, `requiredConfigFields`, `testConnection`, `verifyWebhookSignature`, `parseWebhookEvent`, `lifecycle (onInstall/onUninstall/onUpgrade)`. Connector-registry som lar nye connectors registrere seg ved boot.
4. **Refaktor eksisterende connectors** — La AccountingConnector-implementasjoner (Tripletex/Fiken/PowerOffice/Visma) og PaymentProvider-implementasjoner (Stripe/Klarna/Vipps) arve fra BaseConnector. Migrer eksisterende secrets til SecretStore via engangs-script.
5. **Generisk webhook-ingestor** — Ny rute `/api/webhooks/:kind/:id` som slår opp connector, kaller `verifyWebhookSignature`, lagrer rå payload i `webhook_inbox`, kjører `parseWebhookEvent` og dispatcher til intern event-buss. Felles retry og dead-letter.
6. **Mapping-editor i admin** — Side der admin ser innkomne payload-eksempler per connector og kan dra felter fra payload til intern event-modell (JSONPath-baserte uttrykk lagret i `webhook_mappings`).
7. **Integrasjoner-side** — Ny admin-side under Koblinger som lister alle registrerte connector-typer, viser status (installert/ikke), åpner konfig-form basert på `requiredConfigFields`, og kjører `testConnection` på lagre.
8. **Tester** — Dekk: kryptering/rotering, webhook-verifisering med riktig/feil signatur, mapping-evaluator, refaktorerte connectors fortsatt grønne.

## Relevant files
- `server/services/accounting/connectors/types.ts`
- `server/services/accounting/connectors/registry.ts`
- `server/services/accounting/connectors/tripletex.ts`
- `server/services/payments/payment-provider.ts`
- `server/services/payments/registry.ts`
- `server/services/payments/stripe-adapter.ts`
- `server/services/payments/klarna-adapter.ts`
- `server/services/payments/vipps-adapter.ts`
- `server/routes/webhooks-payments.ts`
- `server/routes/webhooks-resend.ts`
- `server/routes/webhooks-twilio.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
- `shared/schema/accounting.ts`
- `shared/schema/payments.ts`
