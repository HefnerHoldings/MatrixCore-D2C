# Matrix Integration Guide

Komplett dokumentasjon for å integrere Betakaroten.plus med Matrix - ditt sentraliserte system for multi-site og webstore-administrasjon.

## Innholdsfortegnelse

1. [Oversikt](#oversikt)
2. [Oppsett](#oppsett)
3. [Autentisering](#autentisering)
4. [Datasynkronisering](#datasynkronisering)
5. [Webhooks for sanntidsoppdateringer](#webhooks-for-sanntidsoppdateringer)
6. [API-endepunkter](#api-endepunkter)
7. [Eksempelkode](#eksempelkode)
8. [Feilhåndtering](#feilhåndtering)

---

## Oversikt

Betakaroten.plus External API v1 lar Matrix:

- **Hente analytikk** - Sidevisninger, konverteringer, trafikkilder
- **Administrere ordrer** - Les og oppdater ordrestatus
- **Synkronisere innhold** - Artikler, kategorier, maler
- **Administrere abonnenter** - Nyhetsbrev og kontakter
- **Motta sanntidsvarsler** - Webhooks for hendelser

### Arkitektur

```
┌─────────────┐     API v1      ┌──────────────────┐
│   Matrix    │ ◄─────────────► │ Betakaroten.plus  │
│  (Sentral)  │                 │    (Beta)        │
└─────────────┘                 └──────────────────┘
      │                                  │
      │ Webhooks                         │
      ◄──────────────────────────────────┘
```

---

## Oppsett

### Steg 1: Opprett API-nøkkel

1. Logg inn på Betakaroten.plus admin-panel: `https://betakaroten.plus/admin`
2. Gå til **Innstillinger** → **Integrasjoner**
3. Klikk **Ny API-nøkkel**
4. Fyll inn:
   - **Navn**: `Matrix Integration`
   - **Tillatelser**: Velg de du trenger (se tabell nedenfor)
   - **Rate limit**: 1000 (anbefalt)
5. **VIKTIG**: Kopier nøkkelen umiddelbart - den vises kun én gang!

### Tillatelser

| Tillatelse | Beskrivelse | Anbefalt for Matrix |
|------------|-------------|---------------------|
| `*` | Full tilgang | Ja, for sentral admin |
| `analytics:read` | Les analytikkdata | Ja |
| `orders:read` | Les ordrer | Ja |
| `orders:write` | Oppdater ordrer | Ja |
| `content:read` | Les artikler/kategorier | Ja |
| `content:write` | Endre innhold | Valgfritt |
| `contacts:read` | Les abonnenter | Ja |
| `contacts:write` | Administrer kontakter | Valgfritt |
| `settings:read` | Les innstillinger | Ja |
| `settings:write` | Endre innstillinger | Valgfritt |

### Steg 2: Konfigurer Matrix

Lagre følgende i Matrix sin konfigurasjon:

```json
{
  "sites": [
    {
      "id": "betakaroten-pro",
      "name": "Betakaroten.plus",
      "api_base": "https://betakaroten.plus/api/v1",
      "api_key": "btk_xxxxxxxx_yyyyyyyyyyyyyyyyyyyyyyyyyyyy",
      "webhooks_enabled": true
    }
  ]
}
```

### Steg 3: Sett opp Webhooks (valgfritt)

1. I Betakaroten.plus admin → **Integrasjoner** → **Webhooks**
2. Klikk **Ny webhook**
3. Fyll inn:
   - **Navn**: `Matrix Sync`
   - **URL**: `https://matrix.yourdomain.com/webhooks/beta`
   - **Hendelser**: Velg de relevante (se liste nedenfor)

---

## Autentisering

Alle API-kall krever Bearer token i Authorization-header:

```http
GET /api/v1/orders HTTP/1.1
Host: betakaroten.plus
Authorization: Bearer btk_xxxxxxxx_yyyyyyyyyyyyyyyyyyyyyyyyyyyy
Content-Type: application/json
```

### Respons ved ugyldig nøkkel

```json
{
  "error": "Invalid or missing API key"
}
```

HTTP Status: `401 Unauthorized`

---

## Datasynkronisering

### Synkroniseringsstrategier

#### 1. Full Sync (Initial)
Kjør ved første oppsett eller for å gjenopprette data:

```javascript
async function fullSync() {
  // Hent alle ordrer
  const orders = await api.get('/orders?limit=1000');
  
  // Hent alle artikler
  const articles = await api.get('/articles?limit=500');
  
  // Hent kategorier
  const categories = await api.get('/categories');
  
  // Hent abonnenter
  const subscribers = await api.get('/subscribers?limit=1000');
  
  // Lagre i Matrix database
  await matrix.bulkInsert('beta_orders', orders.data);
  await matrix.bulkInsert('beta_articles', articles.data);
  await matrix.bulkInsert('beta_categories', categories.data);
  await matrix.bulkInsert('beta_subscribers', subscribers.data);
}
```

#### 2. Inkrementell Sync
Kjør regelmessig (hvert 5-15 min):

```javascript
async function incrementalSync(lastSyncTime) {
  // Hent kun nylige ordrer
  const orders = await api.get(`/orders?startDate=${lastSyncTime}`);
  
  // Oppdater Matrix
  for (const order of orders.data) {
    await matrix.upsert('beta_orders', order);
  }
}
```

#### 3. Real-time Sync (Webhooks)
Motta oppdateringer umiddelbart via webhooks.

---

## Webhooks for sanntidsoppdateringer

### Tilgjengelige hendelser

| Hendelse | Beskrivelse | Payload |
|----------|-------------|---------|
| `order.created` | Ny ordre opprettet | Ordre-objekt |
| `order.updated` | Ordre oppdatert | Ordre-objekt |
| `order.completed` | Ordre fullført | Ordre-objekt |
| `article.created` | Artikkel opprettet | Artikkel-objekt |
| `article.updated` | Artikkel oppdatert | Artikkel-objekt |
| `article.published` | Artikkel publisert | Artikkel-objekt |
| `article.deleted` | Artikkel slettet | `{ id: string }` |
| `subscriber.created` | Ny abonnent | Abonnent-objekt |
| `subscriber.unsubscribed` | Abonnent avmeldt | Abonnent-objekt |

### Webhook Payload Format

```json
{
  "event": "order.created",
  "timestamp": "2026-01-25T12:00:00.000Z",
  "data": {
    "id": "ord_abc123",
    "status": "pending",
    "firstName": "Ola",
    "lastName": "Nordmann",
    "email": "ola@example.com",
    "phone": "+4799999999",
    "total": 228,
    "createdAt": "2026-01-25T12:00:00.000Z"
  }
}
```

### Signaturverifisering

Alle webhooks inkluderer signatur i header:

```
X-Webhook-Signature: sha256=a1b2c3d4e5f6...
X-Webhook-Event: order.created
X-Webhook-Timestamp: 2026-01-25T12:00:00.000Z
```

**Verifiseringskode (Node.js):**

```javascript
const crypto = require('crypto');

function verifyWebhook(payload, signature, secret) {
  const expected = 'sha256=' + 
    crypto.createHmac('sha256', secret)
      .update(payload)
      .digest('hex');
  
  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expected)
  );
}

// Express middleware
app.post('/webhooks/beta', express.raw({ type: 'application/json' }), (req, res) => {
  const signature = req.headers['x-webhook-signature'];
  const event = req.headers['x-webhook-event'];
  
  if (!verifyWebhook(req.body, signature, WEBHOOK_SECRET)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }
  
  const payload = JSON.parse(req.body.toString());
  
  // Prosesser hendelsen
  handleEvent(event, payload.data);
  
  res.status(200).json({ received: true });
});
```

---

## API-endepunkter

Base URL: `https://betakaroten.plus/api/v1`

### Analytikk

```http
# Oversikt (siste 30 dager)
GET /analytics/overview?days=30

# Sidevisninger
GET /analytics/pageviews?startDate=2026-01-01&endDate=2026-01-31

# Konverteringer
GET /analytics/conversions?startDate=2026-01-01

# Sesjoner
GET /analytics/sessions?limit=1000

# Funnel-hendelser
GET /analytics/funnel-events
```

### Ordrer

```http
# Liste alle ordrer
GET /orders?limit=100&startDate=2026-01-01

# Hent spesifikk ordre
GET /orders/{id}

# Oppdater ordrestatus
PUT /orders/{id}/status
Body: { "status": "completed" }

# Ordrestatistikk
GET /orders/stats/overview?days=30
```

### Artikler

```http
# Liste artikler
GET /articles?status=published&limit=50

# Hent artikkel
GET /articles/{id}

# Opprett artikkel
POST /articles
Body: {
  "title": "Tittel",
  "slug": "url-slug",
  "content": "<p>Innhold</p>",
  "status": "draft",
  "categoryId": "cat_123"
}

# Oppdater artikkel
PUT /articles/{id}
Body: { "status": "published" }

# Slett artikkel
DELETE /articles/{id}
```

### Kategorier

```http
# Liste kategorier
GET /categories

# Hent kategori
GET /categories/{id}

# Opprett kategori
POST /categories
Body: { "name": "Kategori", "slug": "kategori" }

# Oppdater kategori
PUT /categories/{id}

# Slett kategori
DELETE /categories/{id}
```

### Abonnenter

```http
# Liste abonnenter
GET /subscribers?status=active&limit=500

# Hent abonnent
GET /subscribers/{email}

# Opprett abonnent
POST /subscribers
Body: { "email": "test@example.com", "name": "Test" }

# Oppdater abonnent
PUT /subscribers/{id}

# Slett abonnent
DELETE /subscribers/{id}

# Statistikk
GET /subscribers/stats/overview
```

### Multi-site (Sites)

```http
# Liste sites
GET /sites

# Hent site
GET /sites/{id}

# Opprett site
POST /sites
Body: {
  "name": "betakaroten-plus",
  "displayName": "Betakaroten Plus",
  "baseUrl": "https://betakaroten.plus",
  "siteType": "woocommerce"
}

# Oppdater site
PUT /sites/{id}

# Slett site
DELETE /sites/{id}
```

---

## Eksempelkode

### Matrix Integration Class (JavaScript)

```javascript
class BetakarotenConnector {
  constructor(config) {
    this.apiBase = config.api_base;
    this.apiKey = config.api_key;
    this.siteId = config.id;
  }

  async request(method, endpoint, body = null) {
    const options = {
      method,
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
    };
    
    if (body) {
      options.body = JSON.stringify(body);
    }
    
    const response = await fetch(`${this.apiBase}${endpoint}`, options);
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(`API Error: ${error.error}`);
    }
    
    return response.json();
  }

  // Analytikk
  async getAnalytics(days = 30) {
    return this.request('GET', `/analytics/overview?days=${days}`);
  }

  async getPageViews(startDate, endDate) {
    return this.request('GET', `/analytics/pageviews?startDate=${startDate}&endDate=${endDate}`);
  }

  // Ordrer
  async getOrders(options = {}) {
    const params = new URLSearchParams(options);
    return this.request('GET', `/orders?${params}`);
  }

  async getOrder(id) {
    return this.request('GET', `/orders/${id}`);
  }

  async updateOrderStatus(id, status) {
    return this.request('PUT', `/orders/${id}/status`, { status });
  }

  async getOrderStats(days = 30) {
    return this.request('GET', `/orders/stats/overview?days=${days}`);
  }

  // Artikler
  async getArticles(options = {}) {
    const params = new URLSearchParams(options);
    return this.request('GET', `/articles?${params}`);
  }

  async getArticle(id) {
    return this.request('GET', `/articles/${id}`);
  }

  async createArticle(data) {
    return this.request('POST', '/articles', data);
  }

  async updateArticle(id, data) {
    return this.request('PUT', `/articles/${id}`, data);
  }

  async deleteArticle(id) {
    return this.request('DELETE', `/articles/${id}`);
  }

  // Kategorier
  async getCategories() {
    return this.request('GET', '/categories');
  }

  // Abonnenter
  async getSubscribers(options = {}) {
    const params = new URLSearchParams(options);
    return this.request('GET', `/subscribers?${params}`);
  }

  async getSubscriberStats() {
    return this.request('GET', '/subscribers/stats/overview');
  }

  // Sites
  async getSites() {
    return this.request('GET', '/sites');
  }

  // Full sync
  async fullSync() {
    const [orders, articles, categories, subscribers, analytics] = await Promise.all([
      this.getOrders({ limit: 1000 }),
      this.getArticles({ limit: 500 }),
      this.getCategories(),
      this.getSubscribers({ limit: 1000 }),
      this.getAnalytics(30),
    ]);

    return {
      siteId: this.siteId,
      syncedAt: new Date().toISOString(),
      orders: orders.data,
      articles: articles.data,
      categories: categories.data,
      subscribers: subscribers.data,
      analytics: analytics.data,
    };
  }
}

// Bruk i Matrix
const beta = new BetakarotenConnector({
  id: 'betakaroten-pro',
  api_base: 'https://betakaroten.plus/api/v1',
  api_key: 'btk_xxxxxxxx_yyyyyyyyyyyyyyyyyyyyyyyyyyyy',
});

// Synkroniser data
const data = await beta.fullSync();
console.log('Synkronisert:', data.orders.length, 'ordrer');
```

### Webhook Handler for Matrix

```javascript
const express = require('express');
const crypto = require('crypto');

const app = express();
const WEBHOOK_SECRET = 'din_webhook_secret';

// Verifiser signatur
function verifySignature(payload, signature) {
  if (!signature?.startsWith('sha256=')) return false;
  
  const expected = 'sha256=' + 
    crypto.createHmac('sha256', WEBHOOK_SECRET)
      .update(payload)
      .digest('hex');
  
  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expected)
    );
  } catch {
    return false;
  }
}

// Webhook endpoint
app.post('/webhooks/beta', express.raw({ type: 'application/json' }), async (req, res) => {
  const signature = req.headers['x-webhook-signature'];
  const event = req.headers['x-webhook-event'];
  
  // Verifiser
  if (!verifySignature(req.body, signature)) {
    console.error('Ugyldig webhook-signatur');
    return res.status(401).json({ error: 'Invalid signature' });
  }
  
  const payload = JSON.parse(req.body.toString());
  console.log(`[Beta Webhook] ${event}:`, payload.data.id);
  
  try {
    switch (event) {
      case 'order.created':
        await matrix.orders.insert({
          site: 'betakaroten-pro',
          ...payload.data,
        });
        break;
        
      case 'order.updated':
      case 'order.completed':
        await matrix.orders.update(payload.data.id, payload.data);
        break;
        
      case 'article.published':
        await matrix.content.upsert({
          site: 'betakaroten-pro',
          ...payload.data,
        });
        break;
        
      case 'subscriber.created':
        await matrix.subscribers.insert({
          site: 'betakaroten-pro',
          ...payload.data,
        });
        break;
    }
    
    res.status(200).json({ received: true });
  } catch (error) {
    console.error('Webhook processing error:', error);
    res.status(500).json({ error: 'Processing failed' });
  }
});

app.listen(3000, () => {
  console.log('Matrix webhook server running on port 3000');
});
```

---

## Feilhåndtering

### HTTP Statuskoder

| Kode | Betydning | Handling |
|------|-----------|----------|
| 200 | OK | Suksess |
| 201 | Created | Ressurs opprettet |
| 400 | Bad Request | Sjekk request body |
| 401 | Unauthorized | Ugyldig API-nøkkel |
| 403 | Forbidden | Mangler tillatelse |
| 404 | Not Found | Ressurs finnes ikke |
| 429 | Rate Limited | Vent og prøv igjen |
| 500 | Server Error | Kontakt support |

### Rate Limiting

- Standard: 1000 requests/time
- Ved overskredet grense: HTTP 429
- `Retry-After` header angir ventetid

```javascript
async function requestWithRetry(fn, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (error) {
      if (error.status === 429) {
        const retryAfter = error.headers?.get('Retry-After') || 60;
        console.log(`Rate limited. Waiting ${retryAfter}s...`);
        await sleep(retryAfter * 1000);
      } else {
        throw error;
      }
    }
  }
  throw new Error('Max retries exceeded');
}
```

### Logging

Logg alle API-kall for debugging:

```javascript
async function loggedRequest(method, endpoint, body) {
  const start = Date.now();
  
  try {
    const result = await request(method, endpoint, body);
    console.log(`[Beta API] ${method} ${endpoint} - ${Date.now() - start}ms - OK`);
    return result;
  } catch (error) {
    console.error(`[Beta API] ${method} ${endpoint} - ${Date.now() - start}ms - ERROR:`, error.message);
    throw error;
  }
}
```

---

## Sjekkliste for Matrix-integrasjon

- [ ] Opprett API-nøkkel i Betakaroten.plus admin
- [ ] Lagre API-nøkkel sikkert i Matrix konfigurasjon
- [ ] Implementer BetakarotenConnector klassen
- [ ] Sett opp full sync jobb (daglig)
- [ ] Sett opp inkrementell sync (hvert 15. min)
- [ ] Konfigurer webhook endpoint i Matrix
- [ ] Registrer webhook i Betakaroten.plus admin
- [ ] Test webhook-verifisering
- [ ] Implementer feilhåndtering og retry-logikk
- [ ] Sett opp logging og overvåking

---

## Nye endepunkter (MarkedsføringsSenter + Data + Drift)

Se komplett spesifikasjon: [`/docs/MATRIXCORE-MARKETING-CENTER-SPEC.md`](../MATRIXCORE-MARKETING-CENTER-SPEC.md)

### Marketing Performance & Eksperimenter

```http
GET /marketing/performance?days=30
GET /marketing/experiments?status=active
GET /marketing/experiments/:id
PUT /marketing/experiments/:id
POST /marketing/experiments/:id/activate
POST /marketing/experiments/:id/complete
```

### Kunnskapsbase & AI-forslag

```http
GET /marketing/knowledge-base?category=best_practice
POST /marketing/knowledge-base
PUT /marketing/knowledge-base/:id
GET /marketing/ai-proposals?status=proposed
PUT /marketing/ai-proposals/:id/review
POST /marketing/ai-proposals/:id/implement
POST /marketing/ad-spend
```

### Data-endepunkter (rådata)

```http
GET /data/customers?limit=100
GET /data/sessions?startDate=2026-01-01
GET /data/ml-predictions?limit=50
GET /data/ads?days=30
GET /data/reviews?limit=100
GET /data/abandoned-carts?limit=100
GET /data/ab-tests
GET /data/content-plans
GET /data/fraud-profiles?active=true
GET /data/product-economics
```

### Drift-endepunkter (Matrix styrer betakaroten)

```http
POST /control/content-plan/generate
PUT /control/content-plan/:id/approve
POST /control/ai/generate-article
POST /control/audience-sync/:segmentId
POST /control/ab-test
PUT /control/ab-test/:id
PUT /control/pipeline-settings
POST /control/seo/analyze/:articleId
POST /control/keyword-check
PUT /control/product-economics/:slug
PUT /control/pricing
POST /matrix/instructions
```

### Sider (Matrix kontrollerer statiske sider)

```http
GET /pages
GET /pages/:path
PUT /pages/:path
```

---

## Nye webhooks

I tillegg til de 9 eksisterende webhook-hendelsene:

| Hendelse | Beskrivelse |
|---|---|
| `conversion.tracked` | Konvertering registrert |
| `session.completed` | Session fullført |
| `ml.prediction_updated` | ML-prediksjon oppdatert |
| `experiment.result_added` | Eksperiment-resultat lagt til |
| `experiment.completed` | Eksperiment fullført |
| `ai.proposal_created` | Nytt AI-forslag |
| `ai.knowledge_updated` | Kunnskapsbase oppdatert |
| `fraud.alert` | Fraud-varsel |
| `cart.abandoned` | Handlekurv forlatt |
| `review.submitted` | Ny anmeldelse |
| `marketing.performance_updated` | Daglig KPI-oppsummering |
| `content_plan.generated` | Innholdsplan generert |
| `seo.analysis_completed` | SEO-analyse fullført |
| `audience.sync_completed` | Retargeting-sync ferdig |

---

## Support

Ved spørsmål om integrasjonen:
- Komplett spesifikasjon: `/docs/MATRIXCORE-MARKETING-CENTER-SPEC.md`
- Sjekk API-dokumentasjonen: `/docs/api/README.md`
- Se eksempelkode: `/docs/api/examples/`
- OpenAPI spec: `/docs/api/openapi.yaml`
