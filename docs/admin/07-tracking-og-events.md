# Tracking og events

Dette dokumentet beskriver hvordan klikk, sidevisninger, handlinger og funnel-steg registreres.

---

## 1. Klient-side capture

`useUtmCapture`-hooken (`client/src/hooks/useUtmCapture.ts`) gjør følgende ved app-load:

1. Leser fra URL: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `gclid`, `fbclid`
2. Hvis noe finnes → lagrer i `sessionStorage` som `royaltan_utm_data`
3. Hvis sessionStorage er tom og URL har klikk-ID → auto-tagging
4. Sender `POST /api/analytics/pageview` med:
   - visitorId (generert hvis ny)
   - sessionId (eksisterende eller ny)
   - url, referrer
   - alle UTM/klikk-felter

### sessionStorage-nøkler

| Nøkkel | Verdi |
|---|---|
| `royaltan_visitor_id` | Permanent visitor-ID |
| `royaltan_session_id` | Sesjons-ID |
| `royaltan_utm_data` | JSON med alle UTM-felter |
| `royaltan_session_start` | Timestamp |

---

## 2. Server-side ingest

`POST /api/analytics/pageview` (i `server/routes/tracking.ts`):

1. Validerer payload
2. Hvis ingen sesjon med `sessionId` finnes → opprett ny sesjon
   - Lagre UTM/klikk-attribusjon på sesjonen
   - Klassifiser trafikk via `traffic-classifier.ts`
3. Opprett `page_views`-rad

### Sesjons-timeout
30 minutter inaktivitet → ny sesjon ved neste pageview.

---

## 3. Touchpoints (handlinger)

`POST /api/event` (generisk handling):

```jsonc
{
  "sessionId": "...",
  "actionType": "cta_click",
  "payload": { "buttonId": "buy-now" }
}
```

### Vanlige actionType-verdier

| actionType | Beskrivelse |
|---|---|
| `cta_click` | Bruker klikket en CTA |
| `scroll_depth_25/50/75/100` | Scroll-milepæl |
| `video_play` / `video_complete` | Mediahandling |
| `form_field_focus` | Begynte å fylle skjema |
| `external_link_click` | Klikket på ekstern lenke |
| `chat_open` | Åpnet chat |

---

## 4. Funnel-steg

`POST /api/analytics/funnel` (kun for nøkkelsteg):

| Steg | Når det fires |
|---|---|
| `landing` | Første pageview i sesjonen |
| `product_view` | Produktside lastes |
| `checkout_start` | Bruker går til /bestill |
| `phone_entered` | Skriver gyldig telefonnr |
| `purchase` | Bestilling fullført |

Funnel-steg er **superset** av touchpoints — de er en kuratert delmengde for funnel-rapportering.

---

## 5. Trafikk-klassifisering

`server/traffic-classifier.ts` deler trafikk i 6 kategorier:

| Kategori | Heuristikk |
|---|---|
| `ai_search` | Referrer matches `chat.openai.com`, `perplexity.ai`, `claude.ai`, `gemini.google.com`, etc. |
| `organic` | Referrer matches Google/Bing/etc. uten utm_medium=cpc |
| `social` | Referrer matches Facebook/Instagram/TikTok/Twitter uten utm_medium=cpc |
| `paid` | Har utm_medium IN (cpc, paid, ppc) eller gclid/fbclid finnes |
| `direct` | Ingen referrer og ingen utm |
| `referral` | Annen ekstern referrer |

---

## 6. Konverteringsevents (sporet konvertering)

Disse fires til Meta og Google etter at en bestilling er bekreftet:

### Meta CAPI (Conversions API)
- **Endepunkt:** `https://graph.facebook.com/v18.0/{pixel_id}/events`
- **Event:** `Purchase`
- **Felter:**
  - `event_name`: "Purchase"
  - `event_time`: unix
  - `event_id`: idempotens (matches Pixel-event)
  - `user_data`: hashed phone, email, IP, user_agent
  - `custom_data`: value, currency, content_ids
  - `fbclid` (når tilgjengelig)
- **Implementasjon:** `server/facebook.ts`

### Google Enhanced Conversions
- **Endepunkt:** Google Ads API ConversionUpload
- **Event:** Purchase med GCLID
- **Felter:**
  - `gclid`
  - `conversion_action_id`
  - `conversion_value`, `currency_code`
  - Hashed user identifiers
- **Implementasjon:** `server/google-ads.ts`

---

## 7. Forskjell på "events" overalt

Begrepet "event" brukes om mange ting. For klarhet:

| "Event" i kontekst | Hva det egentlig er | Tabell |
|---|---|---|
| Tracking event (klient) | Brukerhandling | `touchpoints` |
| Funnel event | Nøkkelsteg | `funnel_events` |
| Conversion event | Sendes til Meta/Google | `conversions` (lokalt) |
| Pixel event | Det Meta-pixelet fires klient-side | (ikke lagret) |
| WebSocket event | Sanntid-melding til admin-UI | (ikke lagret) |

---

## 8. Datalagring og retensjon

| Data | Anbefalt retensjon |
|---|---|
| `page_views` | 90 dager |
| `touchpoints` | 60 dager |
| `funnel_events` | 1 år (for kohorter) |
| `sessions` | 1 år |
| `conversions` | Permanent (audit) |
| `orders` | Permanent (regnskap) |

> **NB:** Det finnes ingen automatisk pruning per i dag. Bør implementeres når tabellene vokser.

---

## 9. Personvern (GDPR)

- IP-adresser lagres for fraud-detection — bør anonymiseres etter 90 dager
- Hashing av telefon/e-post før Meta/Google-sending er allerede implementert
- Cookie-banner lagrer samtykke separat — sporing pauses hvis ikke samtykket
- Slettingsforespørsler: Slett kunde + tilhørende sessions + page_views, behold orders for regnskap (anonymisert)
