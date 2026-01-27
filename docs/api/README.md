# Betakaroten.plus External API v1

Komplett API-dokumentasjon for ekstern administrasjon av Betakaroten.plus plattformen.

## Innhold

- [Autentisering](#autentisering)
- [API-endepunkter](#api-endepunkter)
- [Webhooks](#webhooks)
- [Feilhåndtering](#feilhåndtering)
- [Rate Limiting](#rate-limiting)

## Autentisering

Alle API-kall krever en gyldig API-nøkkel i `Authorization`-headeren:

```bash
curl -X GET "https://betakaroten.plus/api/v1/articles" \
  -H "Authorization: Bearer btk_abc123_your_secret_key_here"
```

### Opprette API-nøkkel

API-nøkler opprettes i admin-panelet under "Innstillinger" → "Integrasjoner" → "API-nøkler".

1. Logg inn på admin-panelet
2. Gå til "Integrasjoner" i sidemenyen
3. Klikk "Ny API-nøkkel"
4. Velg navn, tillatelser og rate limit
5. Kopier nøkkelen umiddelbart - den vises bare én gang

**Viktig:** API-nøkler administreres kun gjennom admin-panelet av sikkerhetshensyn.

### Tillatelser

| Tillatelse | Beskrivelse |
|------------|-------------|
| `*` | Full tilgang til alle endepunkter |
| `analytics:read` | Les analytikkdata |
| `orders:read` | Les ordrer |
| `orders:write` | Oppdater ordrer |
| `content:read` | Les artikler, kategorier, maler |
| `content:write` | Opprett/oppdater/slett innhold |
| `contacts:read` | Les abonnenter og kontakter |
| `contacts:write` | Administrer kontakter |
| `settings:read` | Les innstillinger |
| `settings:write` | Endre innstillinger |

## API-endepunkter

Base URL: `https://betakaroten.plus/api/v1`

### Analytikk

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/analytics/sessions` | Hent sesjonsdata |
| GET | `/analytics/pageviews` | Hent sidevisninger |
| GET | `/analytics/conversions` | Hent konverteringer |
| GET | `/analytics/funnel-events` | Hent funnel-statistikk |
| GET | `/analytics/overview` | Hent analysesammendrag |

#### Eksempel: Hent analysesammendrag

```bash
curl -X GET "https://betakaroten.plus/api/v1/analytics/overview?days=30" \
  -H "Authorization: Bearer btk_your_key"
```

**Respons:**
```json
{
  "success": true,
  "data": {
    "totalPageViews": 15420,
    "uniqueVisitors": 8932,
    "totalConversions": 245,
    "conversionRate": 2.74,
    "averageSessionDuration": 185
  }
}
```

### Ordrer

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/orders` | Hent alle ordrer |
| GET | `/orders/:id` | Hent spesifikk ordre |
| PUT | `/orders/:id/status` | Oppdater ordrestatus |
| GET | `/orders/stats/overview` | Hent ordrestatistikk |

#### Query-parametere for `/orders`

| Parameter | Type | Beskrivelse |
|-----------|------|-------------|
| `limit` | number | Maks antall resultater (default: 100) |
| `startDate` | ISO date | Filtrer fra dato |

#### Eksempel: Oppdater ordrestatus

```bash
curl -X PUT "https://betakaroten.plus/api/v1/orders/abc123/status" \
  -H "Authorization: Bearer btk_your_key" \
  -H "Content-Type: application/json" \
  -d '{"status": "completed"}'
```

### Artikler

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/articles` | Hent alle artikler |
| GET | `/articles/:id` | Hent spesifikk artikkel |
| POST | `/articles` | Opprett ny artikkel |
| PUT | `/articles/:id` | Oppdater artikkel |
| DELETE | `/articles/:id` | Slett artikkel |
| GET | `/articles/stats/overview` | Hent artikkelstatistikk |

#### Query-parametere for `/articles`

| Parameter | Type | Beskrivelse |
|-----------|------|-------------|
| `status` | string | Filter: draft, published, scheduled |
| `categoryId` | string | Filter etter kategori |
| `limit` | number | Maks antall resultater |

#### Eksempel: Opprett artikkel

```bash
curl -X POST "https://betakaroten.plus/api/v1/articles" \
  -H "Authorization: Bearer btk_your_key" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Fordelene med betakaroten",
    "slug": "fordelene-med-betakaroten",
    "content": "<p>Innhold her...</p>",
    "excerpt": "Kort beskrivelse",
    "status": "draft",
    "categoryId": "kategori-id",
    "metaTitle": "SEO Tittel",
    "metaDescription": "SEO Beskrivelse"
  }'
```

### Kategorier

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/categories` | Hent alle kategorier |
| GET | `/categories/:id` | Hent spesifikk kategori |
| POST | `/categories` | Opprett ny kategori |
| PUT | `/categories/:id` | Oppdater kategori |
| DELETE | `/categories/:id` | Slett kategori |

### Media

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/media` | Hent mediefiler |
| GET | `/media/:id` | Hent spesifikk mediefil |
| PUT | `/media/:id` | Oppdater metadata |
| DELETE | `/media/:id` | Slett mediefil |

### Maler

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/templates` | Hent alle maler |
| GET | `/templates/:id` | Hent spesifikk mal |
| POST | `/templates` | Opprett ny mal |
| PUT | `/templates/:id` | Oppdater mal |
| DELETE | `/templates/:id` | Slett mal |

### Abonnenter

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/subscribers` | Hent alle abonnenter |
| GET | `/subscribers/:email` | Hent abonnent etter e-post |
| POST | `/subscribers` | Opprett ny abonnent |
| PUT | `/subscribers/:id` | Oppdater abonnent |
| DELETE | `/subscribers/:id` | Slett abonnent |
| GET | `/subscribers/stats/overview` | Hent abonnentstatistikk |

### Sider (Multi-site)

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/sites` | Hent alle sider |
| GET | `/sites/:id` | Hent spesifikk side |
| POST | `/sites` | Opprett ny side |
| PUT | `/sites/:id` | Oppdater side |
| DELETE | `/sites/:id` | Slett side |

### SEO-innstillinger

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/page-seo` | Hent alle SEO-innstillinger |
| GET | `/page-seo/:path` | Hent SEO for spesifikk sti |

### Strukturerte data

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/structured-data` | Hent alle strukturerte data |
| GET | `/structured-data/:id` | Hent spesifikk |
| POST | `/structured-data` | Opprett ny |
| PUT | `/structured-data/:id` | Oppdater |
| DELETE | `/structured-data/:id` | Slett |

### Nøkkelord

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/keywords` | Hent nøkkelordforslag |
| POST | `/keywords` | Opprett nytt nøkkelord |
| DELETE | `/keywords/:id` | Slett nøkkelord |

### AI-anbefalinger

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/ai-recommendations` | Hent AI-anbefalinger |
| PUT | `/ai-recommendations/:id/status` | Oppdater status |

### Innholdsplanlegging

| Metode | Endepunkt | Beskrivelse |
|--------|-----------|-------------|
| GET | `/schedules` | Hent alle planer |
| GET | `/schedules/:id` | Hent spesifikk plan |
| POST | `/schedules` | Opprett ny plan |
| PUT | `/schedules/:id` | Oppdater plan |
| DELETE | `/schedules/:id` | Slett plan |

### Administrasjon (kun via admin-panelet)

**Viktig:** API-nøkler og webhooks administreres kun gjennom admin-panelet av sikkerhetshensyn.
De er ikke tilgjengelige via External API v1.

For å administrere API-nøkler og webhooks:
1. Logg inn på admin-panelet på `/admin`
2. Gå til "Integrasjoner" i sidemenyen under "Innstillinger"
3. Administrer API-nøkler og webhooks derfra

## Webhooks

Webhooks lar deg motta sanntidsvarsler når hendelser skjer på plattformen.

### Tilgjengelige hendelser

| Hendelse | Beskrivelse |
|----------|-------------|
| `order.created` | Ny ordre opprettet |
| `order.updated` | Ordre oppdatert |
| `order.completed` | Ordre fullført |
| `article.created` | Artikkel opprettet |
| `article.updated` | Artikkel oppdatert |
| `article.published` | Artikkel publisert |
| `article.deleted` | Artikkel slettet |
| `subscriber.created` | Ny abonnent |
| `subscriber.unsubscribed` | Abonnent avmeldt |

### Webhook-payload

```json
{
  "event": "order.created",
  "timestamp": "2026-01-24T12:00:00.000Z",
  "data": {
    "id": "order-id",
    "status": "pending",
    "customerName": "Ola Nordmann",
    "total": 228
  }
}
```

### Verifisering av signatur

Alle webhook-forespørsler inkluderer en signatur i `X-Webhook-Signature`-headeren:

```javascript
const crypto = require('crypto');

function verifyWebhookSignature(payload, signature, secret) {
  const expectedSignature = 'sha256=' + 
    crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expectedSignature)
  );
}
```

## Feilhåndtering

Alle API-responser følger et konsistent format:

### Suksess

```json
{
  "success": true,
  "data": { ... }
}
```

### Feil

```json
{
  "error": "Beskrivelse av feilen"
}
```

### HTTP-statuskoder

| Kode | Beskrivelse |
|------|-------------|
| 200 | OK |
| 201 | Opprettet |
| 400 | Ugyldig forespørsel |
| 401 | Mangler autentisering |
| 403 | Mangler tillatelse |
| 404 | Ikke funnet |
| 429 | For mange forespørsler |
| 500 | Serverfeil |

## Rate Limiting

Standard rate limit er 1000 forespørsler per time per API-nøkkel. Ved overskredet grense returneres HTTP 429.

```json
{
  "error": "Rate limit exceeded",
  "retryAfter": 3600
}
```

## Eksempelkode

Se `examples/` mappen for fullstendige eksempler i ulike programmeringsspråk.
