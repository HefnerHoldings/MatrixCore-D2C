# 26 — Single-pixel-modell (Task #3033)

## Hva og hvorfor

Tidligere har hver storefront/tema måttet montere sine egne klient-pixels
(`fbq`, `ttq`, `gtag`, GA4-snippet). Det gir tre problemer:

1. **Tre-fire script-tags per side** med hver sin loader, cookie-bruk og
   consent-håndtering — vanskelig å revidere, lett å glemme én.
2. **Datatap pga. ad-blockere og iOS ITP**. Når klient-pixelen blokkeres,
   forsvinner også konverterings-signalet til ads-plattformene.
3. **Inkonsistent dedupe**. Klient-pixel og CAPI/Events-API fyrer fra
   forskjellige `event_id`-rom, så plattformene teller dobbelt.

Single-pixel-modellen erstatter alt dette med **ett MatrixCORE-script-tag**
per front. Pixelen fanger event-strømmen, sender den til
`/api/storefront/v1/tracking/event`, og activation-relayet (Task #3014)
fan-er ut server-side til:

- Meta Conversions API
- TikTok Events API
- Google Enhanced Conversions
- GA4 Measurement Protocol (Task #3033 — ny destinasjon)
- Klaviyo Events API

Alle destinasjonene bruker samme `eventId` som pixelen, så dedupe blir
automatisk korrekt mot eventuelle klient-pixels i `dual`-modus.

## Installasjon på storefront

```html
<script src="https://admin.matrixcore.no/sdk/v1/matrixcore-pixel.js"
        data-front="royal-tan"
        data-api-base="https://admin.matrixcore.no"
        async></script>
```

Attributter:

| Attributt | Påkrevd | Beskrivelse |
| --- | --- | --- |
| `data-front` | Ja | Front-slug (matcher `fronts.slug`). |
| `data-api-base` | Nei | Base-URL til MatrixCORE-admin. Default = origin pixelen serveres fra. |
| `data-debug` | Nei | `true` ⇒ `console.log` for hver event/consent-endring. |

Pixelen eksponerer `window.MatrixCORE` med:

```js
MatrixCORE.track("add_to_cart", { sku: "RT-200", priceMinor: 49900 });
MatrixCORE.identify({ customerId, email, phone });
MatrixCORE.consent({ marketing: true, tracking: true, personalization: false });
MatrixCORE.ready((cfg) => console.log("aktive destinasjoner", cfg.destinations));
```

CustomEvent-broen finnes også for tema-utviklere som ikke vil referere
det globale objektet:

```js
document.dispatchEvent(new CustomEvent("matrixcore:track",
  { detail: { name: "purchase", payload: { orderId, valueMinor, currency } } }));
```

## Tracking-modi per front

Kolonnen `fronts.tracking_mode` (Task #3033) styrer hvordan pixelen oppfører
seg. Bryteren ligger i admin under **Marked → Tracking-konsoll**.

| Modus | Klient-pixels | Server-relay | Når brukes |
| --- | --- | --- | --- |
| `dual` | På | På | Default. Brukes under migrering så plattformene kan dedupe på `eventId`. |
| `server_only` | Av (pixelen returnerer tomt `clientPixels`) | På | Anbefalt sluttilstand. Maks dekning, ingen klient-pixels. |
| `legacy` | På | Av (pixelen fyrer ikke server-relay-events) | Rollback om server-relayet får fundamentale problemer. |

## Consent Mode v2

Pixelen pusher Google Consent Mode v2 ved boot (default = DENIED) og
oppdaterer hver gang `MatrixCORE.consent(...)` kalles. Mapping:

| MatrixCORE-purpose | Google Consent Mode v2-felt |
| --- | --- |
| `marketing` | `ad_storage`, `ad_user_data` |
| `tracking` | `analytics_storage` |
| `personalization` | `ad_personalization`, `personalization_storage` |
| — | `functionality_storage` / `security_storage` hardkodes til `granted` |

`ad_personalization` er bevisst styrt av `personalization`-purpose, ikke
`marketing`. Marketing-samtykke alene lar Meta/Google motta konverteringer
og bygge målgrupper, men personlig tilpasning av annonser krever et
eget samtykke i tråd med EUs DMA/GDPR-tolkning.

Server-side bruker `toGoogleConsentModeV2(state)` i
`server/services/cdp/consent-gate.ts` for samme mapping når GA4 MP
fan-out sender consent-flagg i body-en.

## Migrering fra klient-pixels

Per front, i denne rekkefølgen:

1. **Sett opp server-destinasjoner**. Marked → CDP-destinasjoner. Opprett
   `meta_capi`, `tiktok_events`, `google_enhanced_conversions`,
   `ga4_measurement_protocol`, `klaviyo_events` med credentials.
   Verifiser i Tracking-konsoll at de står som `active`.
2. **Legg inn MatrixCORE-script-tag** i temaets `<head>`. Kopier snippet
   direkte fra Tracking-konsoll så `data-front` og `data-api-base` er
   riktige. La fronten stå i `dual`-modus.
3. **Sjekk dedupe i Meta Events Manager / TikTok Events Manager / GA4
   DebugView** i 24-48 timer. Du skal se klient + server med samme
   `eventId` slik at plattformene dedupliserer.
4. **Skru av klient-pixels** ved å bytte til `server_only`. Tracking-
   konsollen tar effekt på neste config-fetch (60s cache). Eldre script-
   tags i tema-koden bør fjernes etter migrering — `server_only` bare
   tomretter `clientPixels` i config-en, men eksisterende `fbq('init')`-
   kode i temaet vil fortsatt fungere hvis den ligger der.
5. **Verifiser** at events fortsetter å lande i destinasjonene de første
   dagene. Bruk **Test-fyr** i Tracking-konsoll for å sende controlled
   events uten å skitne til ekte konverterings-tellere.

Rollback: bytt tilbake til `legacy`. Server-relayet stopper, klient-
pixels (hvis tema-koden er beholdt) fortsetter alene.

## Test-fyring fra admin

Tracking-konsoll → **Send test**. Sender et syntetisk event gjennom
`/api/admin/cdp/activation/relay-test` mot valgt destinasjon. Bruker
samme `validate()`/`trackEvent()`-sti som ekte relay, men flagger
payload med `testFireFromAdmin: true` slik at det skiller seg i logger.

## Kolonner og kontrakter

| Sted | Hva |
| --- | --- |
| `shared/schema/fronts.ts` | `fronts.trackingMode` + `FRONT_TRACKING_MODES`, `FRONT_TRACKING_MODE_LABELS`. |
| `server/services/multi-tenant-columns.ts` | `ensureMultiTenantColumns()` legger til `tracking_mode` ved oppstart (idempotent). |
| `shared/schema/cdp.ts` | `ga4_measurement_protocol` lagt til i `CDP_DESTINATION_TYPES`. |
| `server/services/cdp/destinations/ga4-measurement-protocol.ts` | Ny adapter. |
| `server/services/cdp/destinations/events-registry.ts` | Registrerer GA4 MP-adapter. |
| `server/services/cdp/destination-credentials.ts` | `apiSecret` som secret-felt for GA4 MP. |
| `server/services/cdp/consent-gate.ts` | `toGoogleConsentModeV2(state)` mapping. |
| `shared/contracts/storefront-v1.ts` | `trackingConfigResponse` + `STOREFRONT_ROUTES.trackingConfig`. |
| `server/routes/storefront-v1.ts` | `GET /api/storefront/v1/tracking/config`. |
| `public/sdk/v1/matrixcore-pixel.js` | Standalone pixel-bundle (serveres via eksisterende `/sdk/v1/*` static-mount). |
| `client/src/pages/admin/_shell/marked/TrackingKonsoll.tsx` | Admin-UI per front. |

## Sikkerhet og personvern

- `/tracking/config` returnerer **aldri** credentials — kun destinasjons-
  typer + statusflag og klient-pixel-ID-er som uansett er public.
- Pixelen sender ingen events før alle `consentPurposes` i config er
  oppfylt. Standard: `["tracking", "marketing"]`. Events før consent
  buffres lokalt og drenes når brukeren samtykker.
- `anonymousId` lagres i `localStorage` (`mc_aid`) og er identifiserbar
  kun innenfor samme browser/profil. Server-relayet hasher e-post/tlf
  før de sendes til Meta/TikTok/Google (eksisterende adapter-oppførsel).
- `tracking_mode = "server_only"` skjuler klient-pixel-ID-ene fra config-
  responsen, men forhindrer ikke at en bevisst lekkasje i tema-koden
  kan re-introdusere dem. Sjekklisten over inkluderer fjerning av gamle
  script-tags etter migrering.
