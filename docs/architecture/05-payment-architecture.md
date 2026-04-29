# Betalingsarkitektur

## Tabeller

- `payment_methods` — registrerte metoder (`vipps`, `klarna`,
  `faktura_ehf`, …). `code` unik. Konfig som JSONB. T2 utvider med
  per-front overstyring.
- `payment_events` — hendelses-logg fra leverandører
  (auth/capture/refund/chargeback). Knyttet til ordre og/eller invoice
  + front. `raw_payload` jsonb for full revisjons-spor.
- `invoices` — fakturaer (egen MOMS-håndtering). T2 implementerer
  PDF-generering, EHF-eksport og betalings-matching mot `payment_events`.
- `orders.payment_method` + `orders.payment_status` — denormalisert
  snapshot for raske queries i admin-listen.

## Per-front-konfig

`fronts.allowed_payment_methods` er en string-array av `code`-verdier.
Tom array = arver default fra `system_settings.credit_rules.methods`.
Front-resolver merger.

## Flyt

1. Kunde velger metode i checkout. Klient sender `paymentMethod` i
   ordre-body.
2. Server validerer mot `req.front.allowedPaymentMethods`.
3. Ordre opprettes med `payment_status='pending'`, `payment_method`-snapshot.
4. Leverandør-webhook treffer `/api/webhooks/<provider>`. Hver
   hendelse persisteres i `payment_events` og oppdaterer
   `orders.payment_status` + (hvis fakturert) `invoices.status`.

T2 leverer faktisk integrasjon. T1 (denne) legger kun fundamentet.
