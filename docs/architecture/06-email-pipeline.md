# E-post-pipeline

## `email_outbox`

Alle utgående transaksjons-e-poster persisteres i `email_outbox` før
sending. Det gir:

- **Retry uten dupliserte sendinger** (`attempt_count`, `last_error`).
- **Audit-spor** (full body + metadata).
- **Per-front-isolasjon** (`front_id` + `email_sender_profile_id`).
- **Scheduling** (`scheduled_for` for utsatt sending).

Status: `queued` → `sending` → `sent` | `failed`.

## Sender-profiler

Per-front avsender lever i `email_sender_profiles`:

- `from_name`, `from_email` (må matche Resend-verifisert domene).
- `reply_to_email`.
- `provider` (`resend`, evt. fallback senere).
- `domain_verified` (boolean — settes av domeneverifiseringsjobb).
- `footer_text` (legalsignatur).

Front med `email_sender_profile_id = null` arver default fra
`system_settings.email_sender_default`.

## Worker

T3 leverer worker som plukker `queued` rader, oppdaterer til `sending`,
kaller Resend, oppdaterer til `sent` med `sent_at` (eller `failed` med
`last_error` + inkrementer `attempt_count`).

## Templates

Eksisterer allerede i `email_templates`. Outbox-rader peker på dem via
`template_key`. Variabler interpoleres ved køing (ikke ved sending) så
historikken er stabil selv om malen endres.
