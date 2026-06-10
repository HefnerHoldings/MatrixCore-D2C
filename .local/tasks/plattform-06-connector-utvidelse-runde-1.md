# Connector-utvidelse runde 1: Shopify, HubSpot, Klaviyo, Slack, Notion, Shipmondo, DocuSign

## What & Why
Når connector-fundamentet er på plass og admin har site-switcher, må vi raskt fylle "top-layer connect"-løftet med konkrete integrasjoner. Denne bolken legger til de syv connectorene som dekker mest verdi for målgruppen vår: Shopify (alternativ commerce-kanal), HubSpot (mest brukte CRM), Klaviyo (mest brukte e-post-marketing utenfor Resend), Slack (operativ varsling), Notion (kunnskaps-deling), Shipmondo (frakt-aggregator utover Bring/PostNord), DocuSign (signering). Alle bygges på samme BaseConnector-mønster.

## Done looks like
- Integrasjoner-sida (fra connector-fundament-bolk) viser de syv nye connectorene som installerbare
- Hver connector kan installeres per front med egne API-nøkler/OAuth-token
- Test-tilkobling-knapp viser grønn ✓ eller tydelig feil-melding
- Shopify: trekker ordre, kunder, produkter inn i admin-databasen; pusher status-oppdateringer tilbake
- HubSpot: synker kunder begge veier (ny kunde i admin → kontakt i HubSpot, ny lead i HubSpot → kunde-utkast i admin), mapper basis-felt
- Klaviyo: synker e-post-kontakter og åpner kanal for å sende segmenter dit, mottar engasjement-data tilbake
- Slack: kanal-velger per front, lar drift-konsoll og workflow-builder sende meldinger til valgt kanal
- Notion: synker valgt database (f.eks. kundeservice-FAQ) inn i admin sin kunnskaps-base
- Shipmondo: alternativ frakt-leverandør med pris-sammenligning mot Bring/PostNord, etikett-utstedelse, sporing
- DocuSign: send dokument til signering fra admin (faktura, kontrakt, samtykke), motta signert PDF tilbake
- Hver connector eksponerer sine action-noder i workflow-builder så de kan kombineres med eksisterende kanaler

## Out of scope
- Salesforce, Pipedrive, Zoho (CRM) — neste runde
- Mailchimp, Brevo, Mailerlite (mail-alternativer) — neste runde
- BigCommerce, Magento (commerce-alternativer) — neste runde
- AI-assistert felt-mapping — egen bolk

## Steps
1. **Shopify-connector** — OAuth-flyt mot Shopify Partners-app, tabeller for shopify-spesifikke ID-er, sync-jobb (ordre/kunder/produkter), webhook-mottak via generisk ingestor.
2. **HubSpot-connector** — OAuth, kontakt/firma-synk, kunde-mapping (vår kunde ↔ HubSpot kontakt), webhook for kontakt-endringer.
3. **Klaviyo-connector** — API-nøkkel-auth, profil-synk, segment-eksport (våre segmenter blir Klaviyo-lister), event-tracking (våre ordre blir Klaviyo-events), engasjements-tilbake-trekk.
4. **Slack-connector** — OAuth (Slack Bot Token), kanal-discovery, send-melding-action, drift-konsoll-integrasjon (alarmer kan rutes til Slack-kanal), workflow-action-node.
5. **Notion-connector** — Internal Integration Token, database-velger, leser rader inn som kunnskaps-base-artikler, periodisk re-sync.
6. **Shipmondo-connector** — API-nøkkel-auth, pris-spørring (sammenlign med Bring/PostNord), etikett-bestilling, sporings-webhook.
7. **DocuSign-connector** — OAuth, send-konvolutt-action med PDF-vedlegg fra admin, signering-status-webhook, signert-PDF-tilbaketrekk til kunde-dokumenter.
8. **Action-katalog-registrering** — Hver connector registrerer sine actions i action-katalogen så workflow-builder ser dem.
9. **Tester** — Dekk: hver connector sin OAuth/auth-flyt (mocket), sync-jobb (mocket API-respons), webhook-mottak, action-kjøring.

## Relevant files
- `server/services/accounting/connectors/types.ts`
- `server/services/payments/payment-provider.ts`
- `server/integrations/`
- `server/routes/integrations-google-search-console.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
- `shared/schema/system.ts`
