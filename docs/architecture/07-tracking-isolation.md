# Tracking-isolasjon

Hver front kan ha sin egen tracking-stack. Det er kritisk fordi:

- **Meta Pixel** rapporterer per pixel-ID. Sammenblanding gjør attribusjon
  meningsløs.
- **Google Ads conversions** må gå til riktig konto + label.
- **GA4** trenger riktig measurement-ID for å holde property atskilt.

## `tracking_profiles`

| Felt                              | Eksempel |
| --------------------------------- | -------- |
| `meta_pixel_id`                   | `1234567890` |
| `meta_access_token`               | `EAAxxxxxxx` (CAPI) |
| `meta_test_event_code`            | `TEST12345` (kun i dev) |
| `google_ads_id`                   | `AW-123456789` |
| `google_ads_conversion_label`     | `abc123` |
| `ga4_measurement_id`              | `G-XXXXXXX` |
| `ga4_api_secret`                  | `xxxxxxxx` (Measurement Protocol) |
| `tiktok_pixel_id`, `tiktok_access_token` | TikTok Events API |
| `gtm_container_id`                | `GTM-XXXXXX` |

## Klient-eksponering

`/api/front/current` returnerer kun **trygge** felt (måle-IDer, ikke
secrets) til klienten. Server-side hendelser (CAPI, Measurement Protocol)
gjøres med fulle credentials i `tracking_profiles`.

## Default-arv

Front uten egen tracking-profil får default fra
`system_settings.tracking_default`. Det betyr at et nytt sub-merke
automatisk havner i hovedkonto-tracking til admin overstyrer.

## Hvorfor ikke env-vars?

Tidligere var `META_PIXEL_ID` og `GOOGLE_ADS_ID` env-vars. Det fungerer
*kun* hvis det er én front. Med multi-front må verdiene ligge i DB
slik at front-resolver kan plukke riktig per request. Env-vars er nå
kun fallback for default-profilen ved første oppstart.
