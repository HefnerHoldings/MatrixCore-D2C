# Abo backend-hardening (transaksjoner, Vipps, IDOR, ytelse, CSV)

## What & Why
Pause/cancel/resume mangler DB-transaksjoner — hvis event-skrivingen feiler etter status-update mister vi audit-trail på sensitive operasjoner. Vipps-abo-renewals har ingen `agreementId`-validering selv om `replit.md`-gotchaen tydelig sier det er påkrevd. `/api/admin/internal-subscriptions/:id` er ikke tenant-scoped og er IDOR-utsatt før Ditt Selskap går live. `listSubscriptionPlans` kjører N+1 for å telle aktive abo. CSV-eksport gjør samme bug som Ordre-T1 (klient-side blob på 50 000 rader). `subscriptions`-tabellen mangler sammensatte indekser for de mest brukte spørringene.

Saken rydder backend-flaten i én pakke uten å røre pris-logikken (A1) eller dunning (A2).

## Done looks like
- Alle status-mutasjoner i `subscription-actions.ts` (`pause`, `resume`, `cancel`, `swapPlan`) går i `db.transaction(...)` som inkluderer både rad-update og `subscription_event`-skriving.
- Zod-skjema på `subscriptions.metadata` med discriminated union per PSP. `vipps`-grenen krever `agreementId: z.string().min(1)`. Validering ved INSERT, og scheduler-pre-check som flagger ugyldige rader.
- Tenant-scoped `requireAdmin`-wrapper brukes på alle abo-routes med `:id`. Avvisning logges som `security_event`.
- `listSubscriptionPlans` bruker én aggregert SQL med `LEFT JOIN ... GROUP BY` for å telle aktive abo per plan i stedet for `Promise.all` over alle planer.
- Streamet CSV-endepunkt `GET /api/admin/subscriptions/export` bruker samme mønster som Ordre-T1 (`res.write` chunked). Klient bytter til redirect-download.
- Sammensatte indekser: `subscriptions(status, next_billing_at)` for scheduler-spørringer, `subscriptions(front_id, status)` for multi-front, `subscriptions(customer_id, status)` for kunde-360.
- `computeProration` (`subscription-actions.ts:224`) bruker faktiske dager mellom `current_period_start` og `current_period_end`, ikke hardkodet 30.
- Audit-event på alle sensitive admin-handlinger (`actor_email`, `actor_id`, før/etter-diff).
- Per-admin rate-limit på `/api/admin/subscriptions/*` (samme mønster som Ordre-T1).

## Out of scope
- Pris-logikk og plan-versjonering (A1).
- Dunning og notifikasjons-utvidelse (A2).
- UI-endringer (A4).

## Steps
1. **Transaksjoner** — Pakk inn alle status-mutasjoner i `db.transaction(...)`. Verifiser at alle event-writes er innenfor transaksjonen.
2. **Vipps-validering** — Discriminated Zod-schema på `subscriptions.metadata`. Migration-script som flagger eksisterende ugyldige rader til drift-konsoll.
3. **Tenant-scope** — Re-bruk wrapper fra Ordre-T1 (eller co-utvikle hvis ikke ferdig); verifiser front-tilgang per ID.
4. **N+1-fiks** — Skriv om `listSubscriptionPlans` til én aggregert SQL.
5. **Streamet CSV** — Nytt endepunkt; klient bytter blob-loop til direct-download.
6. **Indekser** — Drizzle `index(...)`-deklarasjoner; `db:push --force`. Verifiser med `EXPLAIN ANALYZE`.
7. **Korrekt proration** — Bruk `differenceInDays(period_end, period_start)` fra date-fns.
8. **Audit + rate-limit** — Skriv `subscription_event` med actor; throttle-middleware på alle admin-routes.

## Relevant files
- `server/services/subscription-actions.ts`
- `server/routes/subscriptions-admin.ts`
- `shared/schema/orders.ts:104-220`
- `server/auth.ts`
- `server/scheduler/subscription-renewals.ts`
- `client/src/pages/admin/_shell/AbonnementsMotoren.tsx`
- `client/src/hooks/useAdminApi.ts`
