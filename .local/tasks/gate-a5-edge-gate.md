# MatrixCORE Edge-gate (proxy-lag for full kontroll)

## What & Why
Premium-tilbud for kunder som vil at vi skal sitte foran deres eksisterende WP/Woo-side og overstyre forretnings-kritiske ruter (checkout, cart, produkt-personalisering, bot-vern) før requesten treffer kundens server. Kunden beholder URL og design — vi tar over det som krever vår intelligens.

## Done looks like
- Edge-runtime (Cloudflare Worker eller egen Node-proxy) deployes pr. tenant-domene med DNS-pek
- Foran-cache av produktlister fra vårt PIM (TTL + invalidering ved push fra A2)
- Checkout-ruter (`/checkout`, `/cart`, `/produkt/*`) håndteres av oss og bruker storefront-v1, mens resten av siden går rett til origin
- Bot-vern, identitets-scoring og kampanje-personalisering kjører på edge før origin treffes
- Admin kan toggle pr.-rute hva som tas over og hva som passerer
- Observability: latens-, hit/miss-, og fallback-metrikker pr. tenant

## Out of scope
- Full SSR av kundens WP-tema (vi proxy-er bare ruter vi overtar)
- DNS-håndtering hos kunden (vi gir instruksjoner, ikke automat)
- Multi-region failover (kommer senere)

## Steps
1. **Edge-runtime-valg** — Beslutt mellom Cloudflare Workers og egen Node-proxy (Fastify + undici). Dokumenter i `docs/architecture/`.
2. **Konfig-modell** — Per-tenant config som lister overtatte ruter, cache-policy, og auth-modus.
3. **Route-overtagelse** — Implementer overtagelse av checkout/cart/produkt med fallback til origin ved feil.
4. **Edge-cache** — Foran-cache med invalidering via samme `storefront-list-cache`-bus som intern admin.
5. **Bot-vern + scoring på edge** — Flytt fraud-pre-screen ut til edge for raskere TTFB.
6. **Observability** — Metrikker, error-tracking, og admin-dashboard som viser hva edge fanger.
7. **Onboarding-runbook** — Steg-for-steg-doc for å pek DNS, verifisere, og rulle ut.

## Out of scope blockers
Avhenger av at WP-plugin (A3) er stabil og at to-veis sync (A2) holder lokalt cache i synk.
