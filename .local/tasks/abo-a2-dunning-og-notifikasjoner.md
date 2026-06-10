# Dunning-state-maskin og abo-notifikasjoner

## What & Why
`subscription-notifications.ts` er kun 70 linjer og dekker bare `resumed`, `swapped`, `cancelled`. Vi har ingen retry-eskalering ved betalingsfeil, ingen "kort utløper snart"-varsel, ingen "pause slutter snart"-varsel. Sannsynligvis 30-40 % av total churn er involuntary (kort utløpt eller midlertidig betalingsfeil) og vi mister disse uten å løfte en finger. I tillegg er `chargeRenewal` markert "no-op in v1" i `subscription-renewals.ts:264` — admin tror scheduler trekker penger automatisk, men den lager bare faktura. Dette må også avklares i UI.

Saken bygger en ekte dunning-state-maskin og fyller ut notifikasjons-malene som mangler.

## Done looks like
- Ny dunning-state-maskin med stadier: `dunning_attempt_1` (1 d) → `dunning_attempt_2` (3 d) → `dunning_attempt_3` (7 d) → `hard_cancel`. Konfigurerbart per front i `system_settings`.
- Notifikasjons-maler per stadium: e-post + SMS, med oppdatert betalings-link.
- "Kort utløper innen 30 dager"-varsel basert på PSP-metadata (Stripe + Vipps der det er tilgjengelig).
- "Pause slutter om 7 dager"-varsel sendes til kunde med "behold pause"/"avbryt"-CTA.
- "Fornyelse vellykket etter retry"-varsel (positiv retention-touch).
- `chargeRenewal` enten utfører faktisk PSP-charge der adapter støtter det, eller er eksplisitt dokumentert i UI som "Faktura sendt — kunde betaler manuelt".
- Admin-dashbord: "Dunning-pipeline"-widget som viser hvor mange abo er i hvert stadium, recovery-rate, antall hard-cancel siste 30 d.
- Audit-event per dunning-trigger og notifikasjon-sending (idempotent — ingen dobbelt-sending).
- Kvalitets-test som mocker betalingsfeil og verifiserer at full eskalerings-kjede kjøres.

## Out of scope
- Selve PSP-adapter-implementasjonen for `chargeRenewal` (egen sak per PSP).
- A/B-test av dunning-tekster (kommer senere).
- Win-back-kampanjer etter cancel (egen sak A4).

## Steps
1. **Skjema** — Ny `subscription_dunning_state`-tabell (eller utvidelse av subscriptions): `current_stage`, `attempts`, `next_attempt_at`, `last_failure_reason`. Idempotency-key per stage-overgang.
2. **Scheduler-jobb** — Egen dunning-jobb (5 min cadence) som plukker abo med `failed_payment_at` eller forfalt `next_attempt_at`. Kaller PSP-retry hvis adapter støtter det, ellers re-sender invoice-link.
3. **Notifikasjons-maler** — Legg `subscription_payment_failed_1/2/3`, `subscription_card_expiring_30d`, `subscription_pause_ending_7d`, `subscription_payment_recovered` i `email-templates-defaults.ts` og `sms-templates-defaults.ts`.
4. **Kort-utløper-watcher** — Daglig jobb som leser PSP-metadata (Stripe `card.exp_month/year`, Vipps der støttet) og kø varsel.
5. **Pause-utløper-watcher** — Daglig jobb som finner `paused`-abo med `pause_ends_at < now() + 7d` og sender CTA.
6. **`chargeRenewal`-avklaring** — Hver billing-adapter-implementasjon må enten implementere ekte charge eller eksplisitt returnere `charge_method: "manual_invoice"`. UI viser dette i abo-detalj.
7. **Dunning-widget** — Ny seksjon i `AbonnementsMotoren.tsx`: pipeline-stacking + recovery-rate + drill-ned-link til liste filtrert per stadium.
8. **Idempotency** — Notifikasjon-sending bruker `(subscription_id, stage, attempt_n)`-unique-constraint så restart av scheduler ikke spam-sender.
9. **Tester** — Mock Stripe-adapter som returnerer 402 flere ganger; verifiser eskalering, varsler, hard-cancel.

## Relevant files
- `server/services/subscription-notifications.ts`
- `server/scheduler/subscription-renewals.ts`
- `server/scheduler/`
- `server/email-templates-defaults.ts`
- `server/sms-templates-defaults.ts`
- `server/services/payments/`
- `shared/schema/orders.ts`
- `client/src/pages/admin/_shell/AbonnementsMotoren.tsx`
