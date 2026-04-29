# Hvorfor `customers` *ikke* har `frontId`

Dette er en eksplisitt forretningsregel, ikke en glemmelse.

## Forretnings-rasjonale

Svindlere tester samme triks på flere merker. Hvis hver front har sin
egen kunde-tabell, ser vi aldri:

- Samme telefonnummer brukes 3 ganger på vita-pura, 2 ganger på royal-tan,
  1 gang på winter-glow — alle returnert.
- Samme e-post med ulike navn på 4 fronter.
- IP-adresse som triggerer fraud-flag på en front, fortsetter med blanke
  ark på den neste.

For å oppdage dette må kunde-grafen være **global**.

## Implikasjoner

- En kunde-rad har **alle ordrene sine** på tvers av fronter.
- RFM-segmentering, CLV og churn-risk er **organisasjons-vide**.
- Fraud-score akkumuleres over fronter.
- Marketing-konsenter kan være per-front (lagres i `customer_consents`
  med `front_id` kolonne), men kunden selv er global.

## GDPR

Kunden gir samtykke til behandling i organisasjonen, ikke i en enkelt
front. Personvernerklæring må gjøre dette klart. Sletting (right to be
forgotten) er én operasjon — ikke per-front.

## Rapportering per front

Per-front-omsetning og kundetelling beregnes ved å aggregere `orders`
(som *har* `frontId`) gruppert på kunde. Det gir per-front-statistikk
uten å kompromittere cross-front-grafen.

## Tabellene som har `front_id`

- `orders`, `subscriptions`, `invoices`, `email_outbox`,
  `customer_consents`, `payment_events`, `terms_versions`.

## Tabellene som *ikke* har `front_id`

- `customers` (denne forklaringen).
- `articles`, `categories`, `pages` — innhold er bakside-globalt.
- `users`, `api_keys`, `audit_logs` — admin-globale.
- `system_settings`, `pipeline_settings` — globale.
