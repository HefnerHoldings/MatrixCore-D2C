# Sentralisert tracking via MatrixCORE-pixel

## What & Why
I dag fyrer storefronts og kunde-nettsider klient-pixels for Meta, TikTok, Google Ads og GA4 i parallell med at MatrixCORE-SDK-en sender events til vårt CDP-relay. Det gir dobbel-telling, gjør hver kunde-nettside avhengig av riktig pixel-ID-vedlikehold, og fjerner muligheten til å bytte ad-plattform sentralt.

Vi går over til en **single-pixel-modell**: kunden installerer ett MatrixCORE-script-tag. Det scriptet er den eneste tracking-aktøren på siden. MatrixCORE-relayet er ansvarlig for å fane ut til Meta CAPI, TikTok Events, Google Enhanced, GA4 Measurement Protocol, Klaviyo m.fl. Klient-pixels for ad-plattformene fjernes både fra `storefront-template`/`storefront-royal-tan` og fra konfigurasjonen vi gir til eksterne nettsider.

## Done looks like
- En kunde-nettside trenger kun ett `<script src=".../matrixcore-pixel.js" data-front="...">`-tag. Ingen Meta-, TikTok-, GA4- eller Google Ads-pixel ligger direkte på siden.
- Storefront-template og Royal-Tan-storefront sender alle events via MatrixCORE-relay; klient-side `fbq`, `ttq`, `gtag('event', ...)` for konvertering er fjernet.
- Admin ser per front en "Tracking"-side med liste over alle aktive destinasjoner, status, og test-fyring-knapp.
- Pixel-IDene (Meta Pixel ID, GA4 measurement ID, Google Ads conversion ID, TikTok Pixel ID) administreres kun ett sted i MatrixCORE og injiseres i serverside-relayet — ikke i klient-koden.
- Eksisterende fronter får migrasjons-guide og en "kompatibilitets-modus" hvor klient-pixels kan slås av per front uten kode-deploy.
- GA4 Measurement Protocol støttes som ny destinasjon (i tillegg til Meta CAPI, TikTok Events, Google Enhanced, Klaviyo).
- Google Consent Mode v2 mappes fra MatrixCORE consent-state.

## Out of scope
- Server-side GTM-container (kan vurderes i egen task; vi løser samme behov via GA4 Measurement Protocol-adapter).
- Nye ad-plattform-adaptere utover GA4 (Snapchat/Pinterest/LinkedIn CAPI — egen task).
- Fraud-gate på relayet (egen task som avhenger av denne).

## Steps
1. **MatrixCORE-pixel som standalone bundle** — Bygg en liten, ad-fri JS-bundle som installeres med ett script-tag, henter front-config fra `/api/storefront/v1/tracking/config`, holder anonymousId, lytter på `matrixcore:*`-events og sender til ingest-endepunktet. Bundle eksponeres fra et stabilt CDN-aktig endepunkt i admin-backend.
2. **GA4 Measurement Protocol-destinasjon** — Ny adapter under `server/services/cdp/destinations/` etter samme mønster som `meta-capi.ts`, registreres i `events-registry.ts`, lagt til i `CDP_DESTINATION_TYPES` + credential-keys.
3. **Consent Mode v2-mapping** — `consent-gate.ts` eksponerer en oversettelse fra MatrixCORE-consent-formål til Googles `ad_storage`/`analytics_storage`/`ad_user_data`/`ad_personalization`-flagg, og MatrixCORE-pixel sender disse til Google ved første lasting.
4. **Fjern klient-pixels fra storefronts** — Rydd ut all direkte `fbq`, `ttq`, `gtag` for konverterings-events fra `artifacts/storefront-template` og `artifacts/storefront-royal-tan`. Behold kun MatrixCORE-pixel-installasjonen.
5. **Per-front tracking-konsoll** — Ny admin-side under hver front som viser alle aktive destinasjoner, helse fra eksisterende telemetri, test-fyring-knapp som bruker `/relay-test`-endepunktet, og innstillinger for hvilke destinasjoner som skal være på/av.
6. **Migrasjons-guide og kompatibilitets-modus** — Per front: `tracking_mode` med verdier `dual` (klient + server, dagens), `server_only` (anbefalt), `legacy` (kun klient, for rollback). Dokumentere flyt i `docs/architecture/`.
7. **Test og telemetri-validering** — Verifiser at event-id-dedupe fortsatt fungerer når klient-pixelen er borte (server-side eventId må være stabil), og at admin-test-fyring viser ende-til-ende-resultat per destinasjon.

## Relevant files
- `packages/storefront-sdk/src/cdp.ts`
- `packages/storefront-sdk/src/index.ts`
- `packages/dropin-bundle/src/index.ts`
- `server/services/cdp/activation-relay.ts`
- `server/services/cdp/consent-gate.ts`
- `server/services/cdp/destinations/events-registry.ts`
- `server/services/cdp/destinations/meta-capi.ts`
- `server/services/cdp/destinations/tiktok-events.ts`
- `server/services/cdp/destinations/google-enhanced.ts`
- `server/services/cdp/destinations/types.ts`
- `server/routes/storefront-v1.ts`
- `server/routes/tracking.ts`
- `server/routes/admin-cdp-activation.ts`
- `shared/schema/cdp.ts`
- `shared/schema/cdp-activation.ts`
- `shared/schema/fronts.ts`
- `shared/contracts/storefront-v1.ts`
- `shared/contracts/cdp-activation.ts`
- `client/src/pages/admin/_shell/koblinger/integrasjoner/`
- `artifacts/storefront-template/`
- `artifacts/storefront-royal-tan/`
- `docs/architecture/25-cdp-activation.md`
