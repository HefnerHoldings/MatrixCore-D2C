# RR-4 Regel-basert e-post, signed-URL status-side og abo-pause

## What & Why
Når auto-motoren (RR-2) godkjenner en retur, må kunden få riktig e-post med riktig retur-metode (PDF-label vs. QR vs. henting vs. adresse), kunne følge status uten å logge inn, og hvis det er en abo-første-leveranse skal abonnementet kanselleres automatisk. I tillegg trenger vi auto-utløp på returer som henger i kø for evig.

Avhenger av RR-2 fordi mal-valg trigges på `decision='auto_approve'` og abo-cancel trigges på flagget RR-2 setter (`pending_first_delivery_withdrawal`).

## Done looks like
- Ny regel-motor `pickReturnMethod(request, policy)` velger én av: `printable_label` (PDF-vedlegg), `dropoff_qr` (QR-kode, default), `pickup_at_home` (Bring Pickup, VIP/storkunde), `mail_to_address` (manuell fallback). Reglene leser fra `system_settings.return_policy.method_rules`.
- E-post-maler i `email-templates-defaults.ts`: én mal per metode, samt en oppdatert `withdrawal_approved` som rendrer riktig metode-blokk. Inneholder frist (14 dg fra mottatt e-post), tilstands-krav, neste steg, og lenke til status-side.
- Signed-URL status-side `/retur/status/<token>` (på begge storefronts) viser hele tidslinjen uten innlogging. Token er JWT med 30 dg utløp og bare lese-rettigheter på én retur.
- Når retur av første abo-leveranse går til `refunded`: subscription kanselleres automatisk med årsak `withdrawn_first_delivery`, audit-logges, og bekreftelses-mail sendes. Andre/tredje retur lar abo være.
- Auto-utløps-jobber i scheduler: `approved` > 21 dg uten `in_transit` → status `expired` + e-post til kunde. `in_transit` > 30 dg → admin-varsel (men ikke auto-cancel).
- Live frist-validering i storefront-skjemaet (RR-1): hvis `delivered_at + 14d < now`, vises "ikke kvalifisert for angrerett, sendes som reklamasjon" og `request_type` settes automatisk til `reklamasjon`.
- E-post som varsler kunden ved status-overganger: `received` ("vi har mottatt pakken, kontrollerer nå"), `received_inspecting` (kun ved `damaged` → "vi har en sak"), `refunded` (eksisterende `refund_receipt`).

## Out of scope
- Bytte-flow som genererer ny ordre (RR-5).
- Inspector-PWA (RR-5).
- Returrate-rapporter og Kunde360-fraud-flagg (RR-5).

## Steps
1. **Method-regelmotor** — Implementer `pickReturnMethod` som ren funksjon med tester. Konfig under `system_settings.return_policy.method_rules` (vekt/beløp/VIP-kriterier).
2. **E-post-maler** — Utvid `server/email-templates-defaults.ts` med metode-spesifikke maler og felles `withdrawal_approved`-skall som inkluderer riktig blokk. Variabler: frist, ordre-linjer, status-URL, kontaktinfo.
3. **PDF-label-vedlegg** — Når metode = `printable_label`, hent label fra eksisterende PostNord/Bring-integrasjon og legg ved som PDF i Resend-kallet.
4. **Signed-URL status-side** — Ny endpoint `GET /api/storefront/v1/returns/status/:token` som verifiserer JWT og returnerer full tidslinje. Storefront-rute `/retur/status/:token` på royal-tan + template som rendrer den.
5. **Abo-cancel-trigger** — I refund-success-handler (RR-3): hvis `pending_first_delivery_withdrawal`-flagg er satt, kall eksisterende cancel-flow med årsak `withdrawn_first_delivery`. Audit-log + bekreftelses-mail.
6. **Auto-utløps-scheduler** — To jobber under `server/scheduler/`: 21-dg-utløp på `approved`, 30-dg-varsel på `in_transit`. Idempotent med `automation_runs`-mønster.
7. **Live frist-validering** — Utvid storefront-skjemaet og lookup-respons fra RR-1 til å inkludere `delivered_at` og en `eligibility_status` som UI bruker for å vise riktig advarsel.
8. **Tester** — Method-regelmotor (alle kombinasjoner), e-post-rendring (snapshot per mal), token-utløp og forsøk på fremmed token, abo-cancel-trigger (første vs. andre leveranse), scheduler-utløp (idempotens).

## Relevant files
- `server/email.ts`
- `server/email-templates-defaults.ts`
- `server/routes/withdrawals-admin.ts`
- `server/routes/storefront-v1.ts`
- `server/scheduler`
- `server/storage/subscriptions.ts`
- `artifacts/storefront-royal-tan/src/pages`
- `artifacts/storefront-template/src/pages`
- `shared/contracts/storefront-v1.ts`
