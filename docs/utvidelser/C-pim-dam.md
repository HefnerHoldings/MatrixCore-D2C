# C. PIM + DAM

## Status pr. mai 2026

**Levert:**
- `products.brand_id` + `products.tenant_id` lagt til og backfilled av multi-tenant-bootstrap (#2294). Gir et minimums-PIM-fundament for at brand eier produktet.
- Eksisterende variant-data, asset-håndtering (Sharp + remove-image-background) og objekt-storage er urørt og fungerer.
- AI-tagging finnes ikke som dedikert PIM-feature, men `human-pass`-pipelinen (#2414, #2430, #2431) viser at vi har audit/rollback-mønsteret for AI-genererte felt på plass.

**Gjenstår:** Hele C1–C6 — sentralt produkt-master med versjonering, variant-matrise-editor, ekte DAM (asset-bibliotek/AI-tagging/smart-cropping), channel-mapping mot Amazon/Meta/Google, product feeds (XML/CSV), approval-workflow draft→review→published.

## Mål + verdi
**PIM** (Product Information Management): én sannhet om hvert produkt — beskrivelser, attributter, varianter, priser, oversettelser. **DAM** (Digital Asset Manager): sentralt lager for alle bilder/video med smart-tagging og kanal-tilpasning. Sammen er disse forutsetningen for at multi-channel-salg (kategori B) kan fungere uten datakaos.

## Funksjoner

### C1. Sentralt produkt-master
- Én `products`-rad er sannhet. Alle kanaler/storefronts bygger sin visning fra denne.
- Versjonering: alle endringer logges, mulig å se og rulle tilbake.
- Multi-language felter (`name_translations: { nb, en, sv, da }`).
- Multi-currency priser (knyttet til brand eller per-front).
- Custom attributter pr kategori (definert i `product_attribute_schema`).

### C2. Variantmatrise
- Variant-akser definert pr produkt: `[Størrelse, Farge, Materiale]`.
- Hver variant er en rad med egen SKU, EAN, GTIN, vekt, dimensjoner, lagerbeholdning.
- Bulk-redigering (sett pris for alle XL-varianter).
- Bilde pr variant (eller del bilde mellom varianter via fargekode).

### C3. Digital Asset Manager
- Sentralt media-bibliotek (bilder, video, PDF, 3D-modeller).
- Auto-generering av varianter (thumbnails, web-optimalisert, sosiale-media-størrelser).
- AI-tagging: objekt-deteksjon, fargeanalyse, alt-text-generering (bruker GPT-4o vision).
- Bakgrunns-fjerning (vi har `remove-image-background` skill).
- Smart-cropping (fokuser på produktet ved nedskalering).
- Approval-workflow for foto før publisering.
- Asset-til-produkt mange-til-mange.

### C4. Channel-mapping
- Definer en gang: "norsk kategori 'Solkrem' → Amazon Browse Node 11055981".
- AI-oversetter felter ved publisering: norsk produkt-tekst → engelsk Amazon-listing.
- Kanal-spesifikke felt-overstyringer (Amazon trenger spesifikk format på dimensjoner).
- Required-fields-validator: blokker publisering om kanalen krever felt vi mangler.

### C5. Product feeds
- **Google Shopping XML** (allerede skissert i kategori B)
- **Meta Catalog CSV** (Instagram/Facebook Shop)
- **Klaviyo product feed**
- **Custom feeds** (definerbar template via Liquid eller Handlebars)
- Feed-URL pr tenant + signering så bare riktige tjenester kan hente

### C6. Approval-workflow
- States: `draft → review → approved → published`
- Roller (fra `docs/multi-tenant-arkitektur.md`):
  - `brand_admin` kan opprette og sende til review
  - `org_admin` eller dedicated `pim_approver` kan godkjenne
  - Auto-publishing om regler tillater
- Diff-visning før godkjenning (hva endres på publiserte produkter)

## Verktøy + tredjeparts-tjenester
- **Sharp** (har) for bilde-optimalisering
- **`@imgly/background-removal-node`** eller eksisterende `remove-image-background` skill
- **OpenAI Vision (GPT-4o)** for AI-tagging og alt-text
- **Cloudflare Images** eller **Imgix** for CDN + on-demand-transformer (eller egen Sharp-pipeline om vi vil eie)
- **Object storage** (vi har `javascript_object_storage`) for asset-lagring
- **`fast-xml-parser`** for feed-generering
- **`@anthropic-ai/sdk`** (har) for høykvalitets oversettelser i product copy

## Backend vi setter opp selv
- `server/services/pim/` — kjerne-tjenester:
  - `product-master.ts` — CRUD med versjonering
  - `variant-matrix.ts` — variant-genererings-logikk
  - `attribute-schema.ts` — kategori-attribut-definisjoner
  - `approval-workflow.ts` — state-maskin
- `server/services/dam/` — asset-tjenester:
  - `asset-uploader.ts` — opplasting + variant-generering
  - `asset-tagger.ts` — AI-tagging-pipeline
  - `asset-search.ts` — søk i asset-biblioteket
- `server/services/channel-mapper.ts` — felt-mapping pr kanal
- `server/services/feed-generator/` — én generator pr feed-format
- `server/scheduler/feed-rebuild-jobs.ts` — periodisk feed-bygging

## Datamodell-skisse

```ts
// shared/schema/pim.ts
products (... existing ..., master_status, current_version_id, brand_id)
product_versions (id, product_id, version_number, payload_jsonb, created_by, created_at, published_at)
product_attribute_schemas (id, tenant_id, category, schema_jsonb)  -- JSON Schema for hva en produkt-kategori MÅ ha
product_variants (id, product_id, sku, ean, axis_values_jsonb, price_ore, weight_g, ...)
product_translations (product_id, locale, field, value)
product_channel_overrides (product_id, channel_id, field, value)

// shared/schema/dam.ts
assets (id, tenant_id, type, original_url, mime_type, width, height, byte_size, ai_tags[], alt_text_translations_jsonb, status, uploaded_by, created_at)
asset_variants (asset_id, variant_label, url, width, height)  -- thumbnail, og-image, square-1080, ...
product_assets (product_id, asset_id, role, position)  -- main, gallery, packaging, lifestyle
variant_assets (variant_id, asset_id, position)
asset_collections (id, tenant_id, name, description)  -- mappe-struktur
asset_collection_items (collection_id, asset_id)

// shared/schema/feeds.ts
product_feeds (id, tenant_id, channel_type, name, template_ref, signing_secret, last_built_at)
```

## Public API-endepunkter
- `GET /api/v1/products` — list (allerede dekket av A)
- `POST /api/v1/products` — opprett kladd
- `POST /api/v1/products/:id/versions` — opprett ny versjon
- `POST /api/v1/products/:id/publish` — publiser
- `GET /api/v1/products/:id/translations`
- `POST /api/v1/assets` — last opp
- `GET /api/v1/assets/search?q=...&tags=...`
- `POST /api/v1/assets/:id/regenerate-variants`
- `GET /feeds/:tenant_slug/:feed_id.xml` — public feed-URL

## UI-overflater i admin
- **Produkt-master** (under `/admin/produkter/master`):
  - Tabell med filter (brand, kategori, status, kanaler)
  - Bulk-rediger
  - Variant-matrise-editor
  - Channel-mapping-fane pr produkt
  - Approval-kø
- **Asset-bibliotek** (under `/admin/innhold/media`):
  - Grid-visning med filter (tags, type, brukt-av-produkter, dato)
  - Drag-drop-opplasting
  - AI-tagging-status-indikator
  - "Brukt på"-panel pr asset
- **Feeds** (under `/admin/produkter/feeds`):
  - Liste, build-status, public URL, "Bygg på nytt"-knapp

## Avhengigheter
- **A. BaaS** for å eksponere PIM som API (intern bruk + tenant-API).
- Multi-tenant fundament for tenant_id og brand-eierskap.
- Object storage for asset-fil-lagring.

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Variant-matrise + per-variant SKU/lager (uten kanal-mapping) | 1.5 uker |
| **MVP-2** | DAM grunnlag (opplasting, varianter, kobling til produkter) | 2 uker |
| **MVP-3** | AI-tagging + alt-text-generering på assets | 1 uke |
| **V1** | Versjonering + approval-workflow | 2 uker |
| **V1.1** | Multi-language felter + AI-oversettelse | 1.5 uker |
| **V2** | Channel-mapping + Google Merchant feed | 1.5 uker |
| **V2.1** | Meta Catalog feed + Klaviyo feed | 1 uke |
| **V3** | Custom feed-template-builder (Liquid) | 2 uker |

## Risiko + åpne valg
1. **Migrering av eksisterende produkter** — vi har `products` allerede; trenger backfill av versjons-id og brand_id.
2. **Asset-storage-kostnad** — multi-tenant DAM kan vokse fort. Lifecycle-policy: gamle uerstattede ubrukt > 90 dager.
3. **CDN-strategi** — bygge med Sharp on-the-fly (cheap, slow first hit) eller pre-generere alle varianter (dyr storage)?
4. **Approval kompleksitet** — er to nivåer (draft, approved) nok, eller trenger vi `review` mellom?
5. **Multi-language** — full i18n eller bare felter (name, description)? Anbefaler "bare felter" for MVP, full i18n senere.
