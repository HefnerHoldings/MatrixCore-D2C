# TikTok Ads — publiserings-adapter

Implementert i Task #2378. Denne adapteren publiserer ad-creatives fra MatrixCORE
til TikTok Marketing API på samme måte som `meta-publisher.ts` og
`google-publisher.ts` gjør for Meta og Google Ads.

## Filer

- `server/services/ad-platforms/tiktok-publisher.ts` — adapter med
  `publish`, `pauseAd`, `resumeAd`, `fetchAdStatus`.
- `server/services/ad-platforms/tiktok-publisher.test.ts` — enhetstester.
- `server/services/ad-platforms/index.ts` — registrert under nøkkelen
  `tiktok` og lagt til `SUPPORTED_AD_PLATFORMS`.
- `server/scheduler/ad-publish-status-sync.ts` — TikTok lagt til
  `inArray`-filteret så nattlig status-poll plukker opp TikTok-annonser.
- `server/routes/ads.ts` — `/api/admin/ads/creatives/:id/publish` aksepterer
  `tiktok` som plattform-nøkkel.

## Konfig (env / `ad_platform_connections`)

Primær config ligger i `ad_platform_connections`-raden med `platform = 'tiktok'`:

- `accessToken` — OAuth access token fra TikTok For Business.
- `accountId` — TikTok advertiser-ID (numerisk, uten bindestrek).

Fallback-env-vars (samme mønster som Google):

- `TIKTOK_ACCESS_TOKEN`
- `TIKTOK_ADVERTISER_ID`
- `TIKTOK_APP_ID`, `TIKTOK_SECRET` — kun nødvendig hvis vi senere
  implementerer en token-refresh-flyt fra MatrixCORE selv.

## Stub-modus

Når både `ad_platform_connections`-raden mangler/er disconnected OG
`TIKTOK_ACCESS_TOKEN` ikke er satt, kaster adapteren
`AdPublishError("missing_connection")`. Route-laget oversetter dette til
HTTP 412 så UI-en kan vise "TikTok Ads er ikke koblet til ennå" uten å
sprenge dev-miljøet.

## API-bruk

| Operasjon            | Endepunkt                       | Metode |
| -------------------- | ------------------------------- | ------ |
| Verifiser ad-group   | `/v1.3/adgroup/get/`            | GET    |
| Last opp video       | `/v1.3/file/video/ad/upload/`   | POST   |
| Last opp bilde       | `/v1.3/file/image/ad/upload/`   | POST   |
| Opprett ad           | `/v1.3/ad/create/`              | POST   |
| Pause / aktivere     | `/v1.3/ad/status/update/`       | POST   |
| Hent status          | `/v1.3/ad/get/`                 | GET    |

TikTok bruker HTTP 200 selv ved feil — feilen ligger i `code != 0` i
response-bodyen. `tiktokRequest`-helperen sjekker dette og kaster
`AdPublishError("api_error")` med den faktiske TikTok-koden.

## Status-mapping

`fetchAdStatus` mapper TikTok sine `secondary_status` + `operation_status`
til vår normaliserte `AdPlatformReviewStatus` slik at scheduleren kan
oppdatere `adCreatives.publishStatus` uniformt på tvers av plattformer:

| TikTok                                                | Normalisert         |
| ----------------------------------------------------- | ------------------- |
| `ENABLE` + `AD_STATUS_DELIVERY_OK` / `DELIVERY_OK`    | `active`            |
| `DISABLE` / `AD_STATUS_DISABLE`                       | `paused`            |
| `AD_STATUS_AUDIT` / `AD_STATUS_REAUDIT` / `AUDIT`     | `pending_review`    |
| `AD_STATUS_AUDIT_DENY` / `AUDIT_DENY`                 | `rejected`          |
| `DELETE` / `AD_STATUS_DELETE` / 40002 / 40105         | `removed`           |

## Konvertering-tracking

TikTok Pixel + Events API-speilingen bruker samme spesifikke event-kinds
som Meta CAPI (`purchase_pixel`, `purchase_capi`) — definert i
`server/services/tracking/*` og kalt fra checkout-pipelinen, ikke fra
denne adapteren. Adapteren håndterer kun annonse-publisering.

## Pricing-rules-validering

Før upload kjører `runPricingRulesGate(creativeId, "tiktok")`. Hvis
`evaluatePricingRulesForCreative` returnerer `{ block: true, reason }`,
kaster adapteren `AdPublishError("invalid_input", reason)` og hverken
laster opp media eller oppretter annonsen. Modulen lastes dynamisk så
tester ikke trenger profit-engine-stack-en.

**Fail-policy** (viktig for prod):
- Modulen er ikke installert (eldre branch) ⇒ skip stille.
- Modulen finnes, men `evaluatePricingRulesForCreative` kaster ⇒
  **fail-closed i prod** (`NODE_ENV === "production"`): adapteren
  kaster `AdPublishError("api_error")` og blokkerer publiseringen.
  I dev/test logges feilen i konsollen, men publisering tillates så
  lokal utvikling ikke blokkeres av en halv-konfigurert engine.
- Verdict `{ block: true }` ⇒ alltid blokkert, uansett env.

## Out-of-scope for Task #2378

Disse er bevisst ikke implementert i denne adapteren — de følger samme
mønster som Meta/Google og hører hjemme i andre tasks:

- **Campaign + ad-group creation**: `AdPlatformPublisher`-grensesnittet
  krever pre-eksisterende `externalCampaignId` og `externalAdsetId`.
  Adapteren oppretter kun annonser inn i eksisterende ad-grupper. Se
  `server/services/ad-platforms/types.ts` for kontrakten.
- **Performance-snapshots**: Spend/impressions/clicks/conversions hentes
  ikke av denne adapteren. Det skjer via en separat sync-pipeline
  (`matchExternalAds` / read-side-jobs) som behandler alle plattformer
  uniformt utenfor `AdPlatformPublisher`-grensesnittet.
- **Pixel / Events API mirror**: TikTok Pixel og Events API for
  konvertering håndteres i `server/services/tracking/*` av checkout-
  pipelinen, ikke av denne adapteren.

## Begrensninger / TODO

- Kun manuell bid — auto-bidding-strategier er eksplisitt out-of-scope
  for Task #2378.
- Token-refresh er ikke implementert i adapteren ennå. Når TikTok-tokens
  begynner å gå ut i prod, må vi legge til en refresh-flyt à la Google
  (POST mot `/oauth2/refresh_token/`).
- Ingen creative-asset-cache — vi laster opp samme bilde på nytt per
  publish-kall. Dette speiler dagens Meta-adapter, men kan optimaliseres
  ved å lagre `image_id` på `adCreatives.imagePath`.
- AdCreative-tabellen har foreløpig kun `imageUrl`; videoer leses fra et
  ad-hoc `(creative as any).videoUrl`-felt så fremtidige schema-endringer
  ikke trenger å re-deploye adapteren.
