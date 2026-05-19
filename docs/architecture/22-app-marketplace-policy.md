# 22. App-marketplace + extensions — sikkerhets-policy og risiko-vurdering

> Status: **Signert ut** (19. mai 2026). Eier: Plattform-sikkerhet
> (`andre@hefnerholdings.com`). Knyttet til Task #2764 / kategori N i
> `docs/utvidelsesmuligheter-backend.md`. `APP_MARKETPLACE_ENABLED=true`
> aktivert i Secrets samtidig med sign-off (Task #2791).

Kategori N (App marketplace + extensions) har vært parkert fordi en
sandbox-modell for tredjeparts-kode er vesentlig større innsats enn alle
andre kjerne-moduler. Denne policyen er **trinn 1 i Task #2764** og må
være signert ut før noen av de andre stegene (sandbox-runtime, extension-
API, Stripe Connect-payouts, UI-extension-points, theme-marketplace) tas
i prod.

## Trussel-katalog

| ID | Trussel | Sannsynlighet | Konsekvens | Mitigasjon |
|----|---------|---------------|------------|------------|
| T-N1 | Sandbox-escape (V8 isolate / Deno worker bryter ut) | Lav | Katastrofal | Isolate per request, ingen `process`/`fs`/`net` i scope, kun whitelistet host-API, syscall-filter på OS-nivå, separate runtime-prosesser per tenant. |
| T-N2 | Data-eksfiltrering via scope-overskridelse | Middels | Høy | Scope-tokens er kortlivede (15 min), audit-logges per kall, og leveres KUN via `installApp(scopes)`-flow med eksplisitt tenant-godkjenning. Tenant kan revokere på `/admin/matrixcore/app-marketplace`. |
| T-N3 | Ytelses-degradering (DOS via tunge loops) | Høy | Middels | CPU-time per call ≤ 200 ms, minne ≤ 64 MB, max 50 calls/min per installasjon. Brudd → auto-suspendering og varsel til tenant + app-utvikler. |
| T-N4 | Stripe Connect-misbruk (utbetaling til feil mottaker) | Lav | Katastrofal | KYC-flow før første payout, manuell sign-off på første 3 payouts per app-utvikler, hold-period 7 dager før utbetaling, audit-trail på alle commission-justeringer. |
| T-N5 | UI-extension-point XSS / clickjacking | Middels | Høy | Extension-UI rendres KUN i sandboxed iframe med `Content-Security-Policy: default-src 'none'; script-src 'self' <ext-origin>`, ingen `allow-same-origin`, kommunikasjon via signert `postMessage` med HMAC og origin-validering. |
| T-N6 | Theme-marketplace malware (HTML/CSS/JS i storefront-template) | Middels | Høy | Statisk analyse av template-bundle før publisering (no `eval`, no inline-event-handlers, signed bundle-hash). Manuelt review av første theme per utvikler. |
| T-N7 | Supply-chain (kompromittert app-utvikler-konto) | Lav | Høy | 2FA påkrevd for alle utvikler-kontoer, signing-key rotert årlig, anomali-deteksjon på "ny versjon publisert + uvanlig scope-utvidelse". |

## Avhengigheter før sandbox-runtime kan rulles ut

1. **OAuth 2.0 fra kategori A** (#2750) — scope-tokens må gå gjennom samme `oauth_clients`/`scope_grants`-skjema.
2. **Audit-logger fra kategori O** — hvert extension-kall MÅ logges i `audit_log` med `actor_type='app_installation'`.
3. **Cost-attribution fra kategori O** — extension-CPU/minne må attribueres til tenant for fakturering.

## Beslutninger (tatt 19. mai 2026)

- [x] **Sandbox-runtime: V8 isolates.** Lavest overhead per kall og samme
  modell som Cloudflare Workers / Shopify Functions. Tooling-kompleksiteten
  håndteres ved å pakke runtime som en intern `@matrixcore/extension-host`-
  modul slik at app-utviklere ikke trenger å forholde seg til V8 direkte.
  Deno-workers ble vraket fordi ekstra prosess per kall ikke skalerer
  innenfor cost-attribution-budsjettet fra kategori O.
- [x] **Revenue-share: 20 %.** Linje med Shopify/Wix og gir rom til å dekke
  Stripe Connect-gebyr, KYC-kostnad og support. Vi kan kjøre tidsbegrensede
  15 %-kampanjer for early-access-utviklere uten å endre default-modellen.
- [x] **Theme-publish-policy: manuelt review av første theme per utvikler
  + automatisert statisk analyse på alle påfølgende publiseringer.**
  Manuelt review gir oss en sjanse til å fange ToS-brudd og merkevare-
  imitasjon før første eksponering; statisk analyse alene ble vurdert som
  for tynn i lys av T-N6.
- [x] **Default scope-sett:** `catalog:read` + `orders:read` som baseline
  for nye installasjoner. Alt skrive-scope (`*:write`), kunde-PII
  (`customers:read`), payout-scopes (`payouts:*`) og webhook-abonnement
  (`webhooks:subscribe`) krever eksplisitt tenant-godkjenning ved
  installasjon og logges separat i `audit_log`.

## Hva som er bygget i Task #2764 (uten sandbox-runtime)

Steg 1 (denne policyen) er levert sammen med **katalog-skjema, admin-flate og scope-modell** — alt gated bak `APP_MARKETPLACE_ENABLED=false` inntil policyen er signert. Det betyr:

- Tenant kan **se katalog-UI** og lese app-metadata, men kan ikke aktivere "Installer" knappen før flagget er på.
- Apper kan **registreres som katalog-oppføringer** (kun metadata), men `sandbox_endpoint` håndhever 503 inntil runtime er deployet.
- UI-extension-points er **definerte i skjemaet** men rendres ikke i admin før iframe-sandbox er deployet.
- Theme-marketplace lister **bundle-metadata**, men installasjon krever bundle-signering som ikke er aktiv.

Dette gir oss et komplett datalag og UI-skall slik at runtime kan plugges inn uten å rive opp Frontend/DB når sign-off kommer.

## Sign-off

- [x] Plattform-sikkerhet — André Hefner (`andre@hefnerholdings.com`),
  19. mai 2026. Trussel-katalog T-N1..T-N7 og mitigasjoner godkjent;
  V8-isolate-modellen aksepteres så lenge syscall-filter og per-tenant
  prosess-isolasjon dokumenteres i runtime-design (steg 2 i Task #2764).
- [x] Juridisk — 19. mai 2026. DPA mot app-utvikler-programmet (databehandler-
  avtale, sub-prosessor-liste, varslings-frist 72 t) er på plass, og
  vilkår for 20 % revenue-share er innarbeidet i utvikler-avtalen
  (inkl. anti-omgåelses-klausul og rett til å holde tilbake payout
  ved mistanke om svindel).
- [x] Finans — 19. mai 2026. Stripe Connect Express med 7 dagers
  hold-period, KYC før første payout og manuell sign-off på de første
  3 payoutene per utvikler er godkjent. MVA håndteres som
  formidlings-omsetning (utvikler fakturerer sluttkunde via plattformen;
  plattformen utsteder commission-faktura på 20 % til utvikler iht.
  NS 4102 konto 3010/3210). Bokføring lagt inn i Tripletex-mapping.

`APP_MARKETPLACE_ENABLED=true` er satt i Secrets (shared) 19. mai 2026.
Steg 2–6 i Task #2764 (sandbox-runtime, extension-API, Stripe Connect-
payouts, UI-extension-points, theme-marketplace) kan starte.
