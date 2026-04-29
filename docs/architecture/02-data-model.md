# Data-modell

Skjemaet er definert i `shared/schema/fronts.ts`. Her er en samlet
oversikt — for full detalj, se selve filen.

## Nye tabeller (Task #222)

### `system_settings`
Generisk JSONB key/value for global konfig. Nøkler er stable konstanter i
`SYSTEM_SETTING_KEYS`:

- `platform_mode` — `{ mode: "woo_only" | "hybrid" | "standalone" }`
- `default_front_id` — `{ id, slug }`
- `setup_progress` — `{ stepId: { done, skipped, completedAt, data } }`
- `company_default`, `email_sender_default`, `tracking_default`
- `credit_rules`, `fraud_policy`, `accounting_default`, `threepl_default`

### `fronts`
Kunde-vendte enheter. Se `01-multi-front.md`.

Indekser: `slug`, `domain`, `is_active`.

### `company_profiles`
Firmaer som fakturerer. Felt: `name`, `legal_name`, `org_number`,
`vat_number`, `vat_registered`, adresse, IBAN/BIC, `is_default`.

### `tracking_profiles`
Per-front tracking-IDer. Felt: `meta_pixel_id`, `meta_access_token`,
`google_ads_id`, `google_ads_conversion_label`, `ga4_measurement_id`,
`ga4_api_secret`, `tiktok_pixel_id`, `gtm_container_id`, `is_default`.

### `email_sender_profiles`
Per-front e-postavsendere. Felt: `name`, `from_name`, `from_email`,
`reply_to_email`, `provider` (`resend`), `domain_verified`, `footer_text`.

### `terms_versions`
Versjonerte vilkår per front + kind (`terms`, `privacy`, `refund`,
`marketing`). Indeks på `kind` og `front_id`.

### `customer_consents`
Beviser samtykke per kunde × ordre × terms-version. Inneholder IP og
user-agent for revisjons-spor.

### `payment_methods`
Aktive betalingsmetoder. `code` er unik (e.g. `vipps`, `klarna`,
`faktura_ehf`). Konfig som JSONB.

### `payment_events`
Hendelses-logg fra betalingsleverandør (auth, capture, refund, chargeback).
Knyttet til ordre og/eller invoice + front.

### `invoices`
Fakturaer (T2 utvider med PDF-generering + EHF-eksport). Knytter ordre
× kunde × front × company_profile. Status: `draft`, `issued`, `paid`,
`overdue`, `cancelled`.

### `email_outbox`
Kø for utgående e-post. Status: `queued`, `sending`, `sent`, `failed`.
Per-front + per-sender-profil. Worker (T3) plukker `queued` og sender via
sender-profilens provider.

## Endringer på eksisterende tabeller

### `orders`
- `front_id` (nullable, indeks) — peker på fronten ordren tilhører.
- `payment_method` (nullable) — kode fra `payment_methods.code`.
- `payment_status` (nullable, indeks) — `pending`, `authorized`, `captured`,
  `refunded`, `failed`.

Eksisterende rader får default-front-id ved oppstart (idempotent backfill).

### `subscriptions`
- `front_id` (nullable, indeks) — samme som over.

## Tabeller som *ikke* får `front_id`

- **`customers`** — globale på tvers av fronter (cross-front fraud).
  Se `08-fraud-cross-front.md`.
- **`articles`, `categories`, `pages`** — innhold er per-bakside.
- **`pipeline_settings`, `system_settings`** — globale.
