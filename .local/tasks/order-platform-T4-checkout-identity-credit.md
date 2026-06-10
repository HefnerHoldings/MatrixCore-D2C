# Ordre-arkitektur T4: Checkout + identitet + SMS + kreditt + tracking-firewall

## What & Why
Bygger den komplette checkout-pipelinen som er kritisk for både konvertering og svindel-vern. Disse fem fasene (6, 7a, 7b, 7c, 7d) kan ikke splittes meningsfullt — checkout er én sammenhengende sekvensiell pipeline der alle gates kjøres serielt: skjema-validering → identitets-graf → SMS-verifisering → kreditt-sjekk → fraud-blokk → tracking-firewall → ordre-opprettelse. Å levere en halv av dette ville gi en ufunksjonell eller utrygg checkout.

Tracking-firewall er spesielt kritisk: hver svindel-mistenkt ordre som fyrer Meta/Google/TikTok-events, forurenser ad-budsjett-optimaliseringen.

## Done looks like
- Tre checkout-typer fungerer: `form_invoice` (kun-faktura skjema), `form_payment` (skjema med betalings-valg), `cart` (full handlekurv)
- Checkout-type styres av tre lag: globalt → per marked → per produkt (mest spesifikk vinner)
- Standalone-front har egen kundefasade på `/c/[front]/[orderDraft]` som rendrer riktig checkout-type
- Identitets-graf bygges ved hver ordre: noder for telefon/e-post/adresse/navn, kanter mellom dem, signal-deteksjon ved mutasjoner
- SMS-verifisering kreves når policy slår inn (alltid/over-sum/over-score/identitets-mutasjon/faktura-fallback) og slipper for kunder med gyldig 90-dagers bypass
- Kreditt-regelmotor kjører live mot egen reskontro: maks åpen beløp, maks åpne fakturaer, maks forfalte, historisk inkasso, maks per ordre — alt konfigurerbart per marked
- Faktura-fallback til Stripe/Vipps/Klarna trigges automatisk når kunde er kreditt-blokkert og policy tillater
- Score 91+ blokkerer ordre helt, viser kun forskuddsbetalings-PSP-er
- Tracking-firewall: ordre med score 61+ får IKKE tracking-events fyrt (verken server-side CAPI eller browser-side Pixel) før manuell godkjenning
- Honeypot + submit-tid + per-IP/per-telefon rate-limit hindrer botter og SMS-bombing
- Fingerprint (IP, UA, skjerm, tidssone, canvas/audio-hash) lagres på hver ordre for bevisbyrde

## Out of scope
- Stripe-konnektor (T5 — denne setter API-kall mot Stripe, men selve modulen kommer i T5; her stubber vi `PaymentInitiator` og kobler i T5)
- Vipps-/Klarna-konnektorer (T8)
- Identitets-graf-visning i Kunde-360 (T6)
- Manuell review-kø-UI (T6)
- Rapporter (T7)
- BankID-integrasjon (ikke i 13-fase-planen — kanskje fase 13)

## Steps
1. **Dokumentasjon før bygging** — Skriv `docs/architecture/03-checkout-pipeline.md`, `07-fraud-and-identity.md`, `08-tracking-firewall.md`, `09-credit-policy.md`. Sekvens-diagram for checkout-pipeline med alle gates. Score-tabell for identitets-signaler. Eksempler på fallback-flyter.
2. **Datamodell — checkout-policy** — `market_policies` (per marked: checkout-type, betalingsmetoder, valuta, MVA-sats, forfallsdager), `product_checkout_overrides` (per SKU). Resolver-funksjon `resolveCheckoutPolicy(productId, marketCode)` som returnerer effektiv policy.
3. **Datamodell — identitet og svindel** — `identity_nodes` (kind: phone/email/address/name, normalizedValue, occurrenceCount), `identity_edges` (nodeAId, nodeBId, orderId, customerId, observedAt, weight), `identity_mutation_log`. Tilleggsfelt på orders: `identityMutationFlags`, `verificationRequired`, `verificationStatus`, `verifiedAt`, `trackingGateStatus`, `trackingFiredAt`, `trackingApprovedBy`. Tilleggsfelt på customers: `lastVerifiedAt`, `verificationBypassUntil`, `creditStatus`, `creditCheckedAt`.
4. **Datamodell — kreditt** — `credit_policies` (maxOutstandingAmount, maxOutstandingCount, maxOverdueCount, historicInkassoBlock, maxSinglePurchase, appliesTo: global/marked/segment), `credit_check_log` (snapshot av tallene som ble brukt ved hver beslutning).
5. **Datamodell — SMS-verifisering** — `checkout_verifications` (phone, codeHash, orderDraftId, status, attempts, expiresAt, consumedAt, ipAddress, userAgent, createdAt). Bcrypt-hash, 10 min TTL, max 5 forsøk. Separat fra eksisterende `customer_login_codes` for å unngå mål-konflikt.
6. **Datamodell — bot-vern + fingerprint** — `checkout_attempts` (per IP og per phone rate-limit-tracking), `order_fingerprints` (IP, UA, skjermdimensjoner, tidssone, språk, canvas-hash, audio-hash, doNotTrack, sessionRecordingUrl).
7. **Datamodell — tracking-firewall** — `pending_tracking_queue` (orderId, eventKind, payload jsonb, createdAt, firedAt, status), `discarded_tracking_log` (audit av forkastede events).
8. **Normaliserings-utility** — `normalizePhone`, `normalizeEmail` (gmail-tag-stripping), `normalizeAddress` (Postnord-format), `normalizeName`. Brukes overalt før graf-sammenligning.
9. **`IdentityGraphService`** — `recordOrder(order)` skriver noder + kanter atomisk, beregner mutasjons-signaler mot eksisterende graf, returnerer score + flag-liste. Gjenbruker eksisterende `fraud-engine.ts` ved å legge graf-score på toppen av eksisterende fraudScore.
10. **`CreditPolicyService`** — `evaluate(customerId, frontId, orderAmount)` returnerer `{ allowed, blocked, blockReason, snapshot }`. Live-spørring mot `invoice_ledger`. Logger snapshot til `credit_check_log`. Whitelist/blacklist per kunde overstyrer regler.
11. **`SmsVerificationService`** — `request(phone, orderDraftId, ipAddress, captchaToken)` genererer 6-sifret kode, bcrypt-hash, sender via Twilio (gjenbruker mønster fra `customer_login_codes`). `confirm(verificationId, code)` returnerer kort-levetid token. Rate-limit: 3 koder per phone per 30 min, 60 sek mellom forsøk, 5 phones per IP per time. SMS-tekst: `"Din matrixCORE-bekreftelseskode er XXXXXX. Gyldig i 10 minutter. Ikke del koden."`
12. **`CheckoutPipeline.create(orderInput)`** — Sentral funksjon som kjører hele sekvensen: validering → normalisering → identitets-graf-record → SMS-verifiserings-policy-sjekk → 422 hvis kreves og ikke verifisert → kreditt-sjekk hvis faktura → 422 hvis blokk og fallback → 403 hvis blokk og ingen fallback → fraudScore 91+ blokk → consents+fingerprint → ordre-opprettelse → 422 verifikasjon-status returneres til klient. Score 61-90 setter `orders.status='review'`.
13. **`TrackingDispatcher.fire(orderId, eventKind)`** — Sentral guard for alle Meta CAPI / Google / TikTok / GA4 server-side events. Sjekker `orders.trackingGateStatus`: `approved` fyrer som vanlig, `pending_review` skriver til `pending_tracking_queue`, `rejected` til `discarded_tracking_log`. Erstatter direkte kall til eksisterende `fb-conversions.ts` og lignende.
14. **Browser-side tracking-guard** — Frontend-utility som mottar `trackingGateStatus` fra ordre-respons. Hvis `approved`: fyrer dataLayer/fbq som før. Hvis `pending_review`: takkesiden poller `/api/order/:id/tracking-state` hver 5 sek og fyrer events først ved status-endring til `approved`.
15. **`tracking-flush-tick` cron** — Hvert minutt: les `pending_tracking_queue` for ordre med nylig endret status til `approved`, fyr alle events med original ordre-tidspunkt som event_time (Meta godtar 7 dager bakover).
16. **Bot-vern v1** — Honeypot-felt (silent reject hvis utfylt), submit-tid under 3 sek = bot, per-IP og per-phone rate-limit via `checkout_attempts`-tabell.
16b. **Geo-sjekk og telefon-blacklist** — `IdentityGraphService` får to ekstra signal-regler: (a) norsk leveringsadresse + utenlandsk IP gir +20 score (vanlig VPN-bruk hindrer høyere vekt), (b) telefon i `phone_blacklist`-tabell (admin-kuratert + auto-utvidet ved bekreftet svindel) gir +100 score = automatisk blokk. Admin-UI under nettbutikk-svindel for å vedlikeholde blacklist + se IP-geo per ordre.
17. **Standalone kundefasade** — Ny rute `/c/[front]/[orderDraft]` som rendrer riktig checkout-type basert på resolved policy. Tre komponenter: `FormInvoiceCheckout`, `FormPaymentCheckout`, `CartCheckout`. Bruker per-front branding fra T1.
18. **Admin-UI** — `nettbutikk/svindel`-side (SvindelSenter.tsx finnes — utvides) viser fraud-score-bånd med filter for review-kø. `nettbutikk/innstillinger`-side får underseksjoner for kreditt-policy, SMS-verifiserings-policy, tracking-firewall-policy. `koblinger/betalinger`-seksjon for å aktivere/deaktivere faktura per marked.
19. **Stripe-fallback-stub** — Når kreditt blokkerer + policy tillater fallback, returnerer `CheckoutPipeline` `{ requirePsp: true, providers: ['stripe'] }`. Faktisk Stripe-redirect kobles i T5.
20. **Dokumentasjons-oppdatering ved ferdig** — Oppdater alle fire arkitektur-dokumenter med faktisk pipeline-flyt, score-tabeller med endelige vekter, endepunkt-signaturer, og spesielt en sekvens-diagram for "kunde gjør faktura-bestilling" og "kunde med svindel-mistanke gjør Vipps-bestilling".

## Architectural constraints
- **Pipeline er sekvensiell og atomisk**: hele checkout kjører i én transaksjon med ledger-skriv. Hvis noen del feiler, ruller hele tilbake.
- **Tracking-firewall ER hele svindel-vernet**: ingen direkte fbq/dataLayer/CAPI-kall fra annen kode er tillatt — alle MÅ gå via `TrackingDispatcher`. Lint-regel eller code-review-sjekk.
- **Identitets-graf er global, ikke per-front**: en svindler som bytter front skal fortsatt detekteres.
- **Per-marked og per-produkt overstyrer global**: alle policy-funksjoner må følge denne prioriteten.
- **SMS-verifisering bypasses for kjente verifiserte kunder**: `customers.verificationBypassUntil` fritar i 90 dager.
- **Hub-plassering**: checkout-policy + svindel + kreditt under `nettbutikk`. PSP-aktivering under `koblinger`. Tracking-IDs under `koblinger/sporing` (per-front).
- **Bot-vern på alle skjema-submits**: ikke bare checkout — også angrerett-skjema og kontaktskjema.

## Relevant files
- `server/fraud-engine.ts`
- `server/routes/orders.ts`
- `server/routes/customer-portal.ts`
- `server/sms.ts`
- `shared/schema/orders.ts`
- `shared/schema/system.ts`
- `server/services/billing-adapter.ts`
- `client/src/pages/admin/_shell/SvindelSenter.tsx`
- `client/src/pages/admin/_shell/Ordre.tsx`
- `client/src/pages/admin/_routes.ts`
