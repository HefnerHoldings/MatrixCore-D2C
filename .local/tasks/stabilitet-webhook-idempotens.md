# Webhook-idempotens + transaksjonell betalings-pipeline

## What & Why
Alle betalings-webhooks (Stripe, Vipps, Klarna) markerer en hendelse som "behandlet" i `payment_events` FØR forretningslogikken (fakturering, lager-trekk, ordre-status, e-post) er gjort ferdig. Hvis logikken feiler, kommer neste PSP-retry inn, ser dedupe-raden og hopper rett over — ordre blir uten faktura, lager blir ikke trukket. I tillegg skjer disse skrivene utenfor en felles DB-transaksjon, så krasj mellom dem etterlater inkonsistent state.

Dette er den eneste kategorien funn fra stabilitets-runden som direkte kan koste penger eller selge ut tom-lager. Den må fikses før andre optimaliseringer.

I samme slengen audites også de andre webhook-mottakerne (TikTok, PostNord, Bring, Tripletex, Resend, Twilio, WooCommerce-inbound, Bambuser) for samme mønster og rettes der det gjelder.

## Done looks like
- Webhook for hver av Stripe / Vipps / Klarna behandler hele forretningslogikken (status-oppdatering + faktura + lager + e-post-trigger) i én DB-transaksjon, og skriver `payment_events`-dedupe-raden som siste steg i samme transaksjon.
- Hvis transaksjonen ruller tilbake, kommer neste PSP-retry inn på samme event og kjører hele kjeden på nytt — uten dobbel faktura, dobbel e-post eller dobbel lager-trekk (idempotens-sjekker per delsteg holder dette).
- Klarnas dedupe-nøkkel utledes ikke lenger av hentet ordre-state; en stabil event-id fra payload brukes (med dokumentert fallback om feltet mangler).
- Vipps express-hydration (henting av brukerinfo + ordre-oppdatering fra `express-pending@…`-stub til ekte data) er flyttet UT av webhook-stien til en idempotent jobb i scheduler/queue; webhook returnerer fort og hydraten retrier med backoff hvis Vipps er nede.
- Audit-rapport (markdown i `docs/architecture/`) for de øvrige webhook-mottakerne med funn + status (fikset / ikke aktuelt / oppfølging).
- Eksisterende `stripe-webhook-handler.integration.test.ts` og `vipps-webhook-handler.integration.test.ts` utvides med "logikk feiler etter dedupe-skriv"-scenario som skal påvise gammel bug og bevise ny atferd. Tilsvarende ny test for Klarna.
- Ingen regresjon i eksisterende race-condition-tester for inventory og payment.

## Out of scope
- Endre adapter-koden mot PSPene (Stripe-/Vipps-/Klarna-klienten) — kun mottakssiden.
- Migrere bort fra `payment_events` til en annen idempotens-tabell.
- Endre lager-modellen — kun `FOR UPDATE` der det åpenbart mangler i webhook-stien (resten i egen task T-B).
- Endring av `paymentEventBus`-protokollen (fire-and-forget-problemet håndteres separat).
- WooCommerce-utgående token-bucket-multi-node-problemet (kjøres separat hvis aktuelt).

## Steps

1. **Generelt mønster**: Definér en helper `processWebhookEvent(db, providerEventId, fn)` som starter transaksjon, kjører `fn(tx)`, og COMMIT-er bare hvis `fn` returnerer OK. Dedupe-skriv legges som siste steg i `fn` innenfor samme transaksjon. Hvis providerEventId allerede finnes (sjekkes innenfor transaksjonen med `FOR UPDATE` / unique-violation-handling), returneres tidlig som "allerede behandlet".
2. **Stripe**: Refaktorér `stripe-webhook-handler.ts` til å bruke helperen. All forretningslogikk (status-update, faktura-utstedelse, lager-trekk, e-post-trigger) inn i samme transaksjon. E-post-utsending skal være en queue-enqueue (idempotent på `notification_log.idempotency_key`), ikke direkte send fra webhook.
3. **Vipps**: Samme mønster. I tillegg: identifisér express-hydration-blokken (rundt linje 452 i `vipps-webhook-handler.ts`), flytt logikken til en ny jobb `vippsExpressHydrationJob` i scheduler med `automation_runs.idempotency_key = vipps_hydrate:${orderId}`, og la webhook bare enqueue. Webhook svarer 200 så snart event er registrert.
4. **Klarna**: Bytt dedupe-nøkkel-utledning fra "hentet state" til payload-event-id (eller stabil hash av payload hvis Klarna ikke gir id — dokumentér valg). Samme transaksjonelle mønster som Stripe.
5. **Audit av øvrige mottakere**: Gå gjennom `server/routes/` og `server/services/` for webhook-handlers (TikTok, PostNord-status, Bring-status, Tripletex-callback, Resend-events, Twilio DLR, WooCommerce-inbound, Bambuser-events). For hver: noter (a) signatur-verifikasjon fail-closed, (b) idempotency-mønster, (c) transaksjonell logikk. Skriv `docs/architecture/20-webhook-stability-audit.md`. Fiks der mønsteret er åpenbart galt; opprett TODO med eier hvis fiksen er stor.
6. **Test-utvidelser**: Skriv én test per fikset webhook som monterer scenario: "dedupe-rad ikke skrevet før fail, første call feiler, andre call lykkes" og "ved suksess skrives dedupe-rad og andre call returnerer ok uten å re-kjøre delstegene".
7. **Manuell røyk-test i dev**: Trigg en Stripe test-event som tvinger feil midt i flyten (mock at `decrementStockForOrder` kaster), verifiser at andre call faktisk re-kjører.

## Architectural constraints
- Bruk `withTenantScope(tenantId, tx => …)` for transaksjoner — setter `app.current_tenant_id` korrekt (#2867).
- Faktura-nummerering må fortsatt være sekvensiell pr. NS 4102 — `billing/sequence.ts` må kalles INNENFOR samme transaksjon.
- `paymentEventBus.emit()` kalles ETTER COMMIT (ikke inne i tx), ellers risikerer vi å varsle om en betaling som så ruller tilbake.
- E-post (Resend) må ikke sendes direkte fra webhook-trans; bare enqueue inn i notification-pipeline.

## Relevant files
- `server/services/payments/stripe-webhook-handler.ts:35-53,178-234`
- `server/services/payments/vipps-webhook-handler.ts:186,452`
- `server/services/payments/klarna-webhook-handler.ts:167`
- `server/services/payments/payment-event-bus.ts:84,129`
- `server/services/billing/sequence.ts`
- `server/db-scope.ts`
- `server/scheduler/index.ts`
- `server/routes/marketplace-stripe-webhook.ts`
- `server/services/payments/__tests__/stripe-webhook-handler.integration.test.ts`
- `server/services/payments/__tests__/vipps-webhook-handler.integration.test.ts`
