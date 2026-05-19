# C. PIM + DAM

## Status pr. mai 2026

**Levert (Modul C ferdig — #2751):**
- Sentralt produkt-master med versjonering, diff, rollback og approval-workflow (#2439).
- Variantmatrise-editor med bulk-redigering av SKU/EAN/pris/lager. Pre-validering mot lokale duplikater, kryss-produkt-konflikter og EAN-kollisjon. Atomisk save via `/api/admin/products/:productId/variants/bulk-by-ids` med swap-safe transaksjon og audit pr. variant (#2496/#2751).
- AI-oversettelse av produkttekst per locale via `gpt-4o-mini` (`/translations/ai`). Manuelle/post-edit-oversettelser bevares — AI overskriver kun rader uten `source='manual'` (#2496).
- DAM-bibliotek med AI-tagging, smart-crop, kanal-mapping (Google/Meta), feed-generator (XML/CSV), approval-flyt (#2439).
- **DAM rights-administrasjon (#2751)**: per-asset lisens-type (`owned|cc|stockphoto|licensed|unknown`), innehaver, lisens-bevis-URL, utløpsdato. Scheduler `dam-license-expiry` varsler 30 dager før utløp (én gang, idempotent via `license_expiry_warning_sent_at`) og setter `approvalStatus='rejected'` + `licenseHiddenAt` ved utløp — publisering blokkeres til ny utløp settes. Full historikk i `dam_license_history`. Admin-flate: `/admin/innhold/dam-lisens`.
- `products.brand_id` + `products.tenant_id` lagt til og backfilled av multi-tenant-bootstrap (#2294).

**Gjenstår:** Ingen kritiske mangler. Videre arbeid kan vurderes (egne tasks): per-attributt AI-oversetting (i dag dekker oversettelses-flyten produkttekstene; attributter kan utvides), feeds-validator mot license-status (auto-ekskluder skjulte assets fra Google Shopping XML).

## Mål + verdi

PIM blir den ene sannheten om hvert produkt — beskrivelser, attributter, variant-matrise (størrelse × farge × materiale med per-variant SKU og EAN), oversettelser og per-kanal-overstyringer. DAM blir det sentrale media-biblioteket med Sharp-pipeline, AI-tagging via GPT-4o vision, smart-cropping og approval-flyt. Sammen er disse forutsetningen for at multi-channel salg (B) og søk/anbefalinger (G) kan stå på rene, versjonerte produkt-data uten at hver kanal ender med sin egen drift av produktinformasjonen. Verdien er konkret: marketplace-publisering uten manuell omskriving, feeds som ikke faller på "missing GTIN", og en single source of truth som operatorer kan bulk-redigere uten å risikere å sende halvferdige endringer ut til Google Shopping.

## Funksjoner

### C1. Sentralt produkt-master med versjonering

- `products`-raden er kanonisk; alt annet (storefront, feeds, marketplaces) leser fra den eller en avledet versjon.
- `product_versions` snapshotter hele payload-en (name, description, attributes, basePriceOre, mediaList, variantSummary) hver gang en redaktør sender et utkast til review. State-maskin: `draft → review → approved → published → archived` (allerede definert i `PRODUCT_MASTER_STATUSES`).
- `product_version_events` logger hver state-transisjon med `actorId` + `reason`. Rollback = lag ny versjon basert på eldre payload (aldri muter en publisert rad in-place).
- `product_attribute_schemas` definerer hva en kategori MÅ ha (f.eks. "solkrem" krever `spfRating: enum`, `volumeMl: number`). Validator kjøres ved `submitForReview` og blokkerer transisjon hvis required-felt mangler.
- Multi-language via `product_translations` (én rad pr. (productId, locale, field), kilde = `manual | ai`).
- Diff-visning: server kalkulerer JSON-patch mellom siste publiserte versjon og kandidat — UI viser feltvis rød/grønn.

### C2. Variantmatrise (størrelse × farge × materiale)

- Variant-akser defineres pr. produkt i `products.attributes.variantAxes: [{ key, label, values[] }]`. Vanlig sett: `["size", "color", "material"]`, men vi tillater fri konfigurasjon (f.eks. solkrem med `["volumeMl", "spfRating"]`).
- `product_variants.axisValues` er `{ size: "L", color: "Sort", material: "Bomull" }` — én rad pr. kombinasjon. Per-variant SKU, EAN, GTIN, vekt, dimensjoner og lagerbeholdning (`inventoryQty`).
- Matrise-generator: gitt akse-spec lager den krysset, hopper over kombinasjoner som er markert "ikke tilgjengelig", og bevarer eksisterende SKUer ved re-generering.
- Bulk-redigering: "sett pris +50 kr på alle XL", "sett vekt 250 g på alle Sort/Bomull", med dry-run-preview.
- Bilde pr. variant via `variant_assets` (mange-til-mange). Default: arve fra produktets `product_assets` med samme fargeswatch hvis ingen variant-spesifikk er satt.

### C3. Digital Asset Manager med smart-tagging

- Sentralt media-bibliotek (`assets`): bilde/video/dokument/audio. Original lagres i Replit Object Storage (`/objects/...`). `asset_variants` holder Sharp-genererte responsive utgaver: `thumb (320)`, `medium (768)`, `full (1600)`, `square-1080`, `og-image (1200×630)`, alle i WebP+AVIF.
- AI-tagging-pipeline kalles asynkront etter opplasting:
  - GPT-4o vision (`/v1/chat/completions` med `image_url`) genererer objekt-tags, scenebeskrivelse, dominante farger, og alt-text på norsk + engelsk. Skrives til `assets.aiTags[]` + `assets.altTextTranslations`.
  - CLIP-embedding (via OpenAI `text-embedding-3-large` på AI-generert beskrivelse) lagres i `asset_embeddings.embedding` (vektor 1536-d) for likhets-søk og duplikat-deteksjon.
- Smart-cropping: GPT-4o gir fokuspunkt (`focalX/focalY` 0–100), Sharp bruker `extract` med fokuspunkt-bevaring ved square/og-crop.
- Bakgrunns-fjerning via eksisterende `remove-image-background` skill — admin trykker "fjern bakgrunn", original bevares, ny variant lagres som `label: 'transparent'`.
- Approval-flyt for bilder før publisering (`assets.approvalStatus = draft|review|approved|rejected`) — speiler Article Hub.
- "Brukt på"-panel: query mot `product_assets` + `variant_assets` + `asset_collection_items` viser hvor et asset brukes før sletting.

### C4. Channel-mapping (norsk → engelsk Amazon-felt via AI)

- `channel_field_mappings` definerer per (tenant, channelKey, category) en regelliste: `{ field: "title", source: "translation.en.name", required: true, fallback: "master.name" }`.
- Source-DSL: `master.<field>`, `translation.<locale>.<field>`, `attribute.<key>`, `variant.<axis>`, `asset.<role>.url`.
- AI-oversetter: ved første publisering til en engelsk-språklig kanal kjøres `translateProductForChannel(productId, channelKey, targetLocale)` mot Anthropic Claude med kanal-spesifikt system-prompt (Amazon-stil ≠ Meta-stil ≠ Google-stil). Resultat lagres som `product_translations` med `source: 'ai'` og `reviewedAt: null` — UI markerer "trenger menneskelig godkjenning".
- Per-produkt felt-overstyringer i `product_channel_overrides` (eks: Amazon krever `bullet_points` i punktliste, Meta vil ha hashtag-rik tekst).
- Required-fields-validator kjøres FØR publisering til kanalen og returnerer en strukturert feilliste (`{ field, reason, suggestedSource? }`) som UI viser inline.

### C5. Product feeds (Google Shopping XML, Meta CSV, Klaviyo)

- `product_feeds` definerer hver feed: format (`google_shopping_xml | meta_catalog_csv | klaviyo_jsonl | custom_handlebars`), brand/locale/currency-filter, signing-secret.
- Public URL: `/feeds/<tenantSlug>/<feedSlug>.<ext>?sig=<hmac>&exp=<unix>`. HMAC over `slug + exp` med `signingSecret`. Default 7d-gyldighet, fornyes ved hver build.
- Generator-arkitektur: `FeedGenerator`-grensesnitt (build, contentType, fileExt). En adapter pr. format. Output streames til Object Storage (`cachedOutputPath`), serveres med `Cache-Control: public, max-age=900`.
- Bygges av `server/scheduler/feed-rebuild-jobs.ts` hver 30. min for aktive feeds + on-demand via admin-knapp. Bygge-status lagres i `lastBuiltAt/lastBuiltSize/lastBuiltItemCount/lastError`.
- Custom feeds: Handlebars-template i `template_ref` (peker på `custom_feed_templates.template_text`) med en `productContext`-helper som tilbyr alle kanal-mappede felter.

### C6. Approval-workflow (kladd → review → publisert)

- Speiler Article Hub: rollene `brand_admin` (utkast + send til review), `org_admin`/`pim_approver` (godkjenn/publiser), `operator` (les + foreslå endringer).
- Hver transisjon krever `reason` (≥10 tegn) hvis fra `review→draft` (avvist) eller `published→archived`.
- Auto-publish-regler pr. brand: "auto-publiser AI-oversettelser etter 7 dager hvis ingen review", "krev to godkjennere over X kr basis-pris".
- Inbox: `/admin/produkter/godkjenninger` viser kø for innloggede approvers, sortert eldste først, med diff og publiser-knapp.

## Datamodell

Eksisterende skjema i `shared/schema/pim.ts` og `shared/schema/dam.ts` dekker det meste. Nye/utvidede tabeller under (alle med `tenant_id` der det gir mening, alle pris-felt med `_ore`-suffiks, alle FK eksplisitt, ensure-only-objekter unngås).

```ts
// shared/schema/pim.ts — nye tabeller
export const productAttributeValidations = pgTable("product_attribute_validations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  productId: varchar("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  versionId: varchar("version_id").references(() => productVersions.id, { onDelete: "cascade" }),
  channelKey: text("channel_key"),                  // null = master-validering
  field: text("field").notNull(),
  severity: text("severity").notNull(),             // "error" | "warning"
  message: text("message").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("pav_product_idx").on(t.productId, t.createdAt),
  index("pav_tenant_idx").on(t.tenantId),
]);

export const customFeedTemplates = pgTable("custom_feed_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  engine: text("engine").notNull().default("handlebars"), // "handlebars" | "liquid"
  templateText: text("template_text").notNull(),
  contentType: text("content_type").notNull().default("application/xml"),
  fileExt: text("file_ext").notNull().default("xml"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [uniqueIndex("custom_feed_templates_tenant_name_uq").on(t.tenantId, t.name)]);

export const productFeedBuildLog = pgTable("product_feed_build_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  feedId: varchar("feed_id").notNull().references(() => productFeeds.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
  itemCount: integer("item_count"),
  byteSize: integer("byte_size"),
  status: text("status").notNull().default("running"), // running | ok | error
  error: text("error"),
  triggeredBy: text("triggered_by").notNull().default("scheduler"), // scheduler | manual | api
}, (t) => [index("pfbl_feed_idx").on(t.feedId, t.startedAt.desc())]);

// shared/schema/dam.ts — nye tabeller
export const assetEmbeddings = pgTable("asset_embeddings", {
  assetId: varchar("asset_id").primaryKey().references(() => assets.id, { onDelete: "cascade" }),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  model: text("model").notNull(),                  // "text-embedding-3-large"
  embedding: jsonb("embedding").notNull().$type<number[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [index("asset_embeddings_tenant_idx").on(t.tenantId)]);

export const assetTagJobs = pgTable("asset_tag_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  assetId: varchar("asset_id").notNull().references(() => assets.id, { onDelete: "cascade" }),
  tenantId: varchar("tenant_id").notNull(),
  status: text("status").notNull().default("queued"), // queued|running|done|error
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  idempotencyKey: text("idempotency_key").notNull(),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("asset_tag_jobs_idem_uq").on(t.idempotencyKey),
  index("asset_tag_jobs_status_idx").on(t.status, t.createdAt),
]);

// products.attributes.variantAxes — ingen ny kolonne, men kontrakt:
// type VariantAxis = { key: string; label: string; values: string[] };
// products.attributes = { variantAxes?: VariantAxis[]; ... }
```

Indexes vi støtter oss på (eksisterer): `products_master_status_idx`, `product_versions_status_idx`, `product_versions_product_version_uq`, `product_translations_product_locale_field_uq`, `assets_tenant_idx`, `assets_approval_idx`, `product_feeds_tenant_slug_uq`.

## Kode-arkitektur

```
server/services/pim/
  product-master.ts          // CRUD + transisjoner
  product-versioning.ts      // snapshot, diff, rollback
  variant-matrix.ts          // matrise-generator + bulk-update
  attribute-schema.ts        // load/cache + validate(payload, category)
  approval-workflow.ts       // state-machine + permission-gate
  channel-mapper.ts          // resolveValue(source, ctx) + validateForChannel
  ai-translator.ts           // Anthropic-basert, kanal-spesifikk

server/services/dam/
  asset-uploader.ts          // multipart -> Object Storage -> Sharp pipeline
  asset-variant-pipeline.ts  // genererer thumb/medium/full/og/square
  asset-tagger.ts            // GPT-4o vision -> aiTags + altTextTranslations
  asset-embedder.ts          // text-embedding-3-large -> assetEmbeddings
  asset-search.ts            // tag-/embedding-likhet + tenant-scope
  smart-crop.ts              // focal-point -> Sharp extract

server/services/feed-generator/
  index.ts                   // FeedGenerator-registry
  google-shopping-xml.ts
  meta-catalog-csv.ts
  klaviyo-jsonl.ts
  custom-handlebars.ts
  feed-runner.ts             // build, sign, store, log

server/scheduler/
  feed-rebuild-jobs.ts       // cron, 30 min
  asset-tag-worker.ts        // queue-poller for assetTagJobs

server/routes/
  admin-pim.ts               // /api/admin/pim/*
  admin-dam.ts               // /api/admin/dam/*
  admin-pim-feeds.ts         // /api/admin/pim/feeds/*
  public-feeds.ts            // /feeds/:tenantSlug/:feedSlug.:ext

client/src/pages/admin/_shell/produkt-master/
  index.tsx                  // tabell + filter
  detalj.tsx                 // master-form, oversettelses-fane
  variant-matrise.tsx        // matrise-editor
  godkjenninger.tsx          // approval inbox
  channel-mapping.tsx        // kanal-overstyringer
  feeds.tsx                  // feed-liste + build
client/src/pages/admin/_shell/dam/
  bibliotek.tsx              // grid + filter
  asset-detalj.tsx           // metadata, AI-tags, "brukt på"
  kolleksjoner.tsx
client/src/components/admin/pim/
  VariantMatriseTabell.tsx
  AksePanel.tsx
  BulkEditModal.tsx
  DiffVisning.tsx
  ApprovalKnapper.tsx
client/src/components/admin/dam/
  AssetGrid.tsx
  AssetUploader.tsx
  AiTagBadge.tsx
  BruktPaaPanel.tsx
shared/schema/pim.ts, dam.ts (utvides)
```

Kjerne-signaturer (ingen implementasjon):

```ts
// server/services/pim/product-master.ts
export async function createDraftProduct(input: {
  tenantId: string; brandId: string; name: string; category: string;
  actorId: string;
}): Promise<{ productId: string; versionId: string }>;

export async function submitForReview(productId: string, actorId: string, notes?: string): Promise<ProductVersion>;
export async function approveVersion(versionId: string, actorId: string): Promise<ProductVersion>;
export async function publishVersion(versionId: string, actorId: string): Promise<{ productId: string; publishedAt: Date }>;
export async function rollbackToVersion(productId: string, targetVersionId: string, actorId: string): Promise<ProductVersion>;

// server/services/pim/variant-matrix.ts
export interface VariantAxis { key: string; label: string; values: string[] }
export function expandAxes(axes: VariantAxis[]): Array<Record<string, string>>;
export async function generateVariantsForProduct(
  productId: string,
  axes: VariantAxis[],
  options?: { skuPattern?: string; preserveExisting?: boolean }
): Promise<{ created: number; skipped: number; total: number }>;
export async function bulkUpdateVariants(
  productId: string,
  filter: Partial<Record<string, string>>,
  patch: { priceOverrideOre?: number; weightGrams?: number; inventoryQty?: number }
): Promise<{ updated: number; preview: Array<{ variantId: string; before: any; after: any }> }>;

// server/services/pim/approval-workflow.ts
export type Transition = "submit_for_review" | "approve" | "publish" | "reject" | "archive";
export async function transition(
  versionId: string,
  transition: Transition,
  ctx: { actorId: string; roles: TenantRole[]; reason?: string }
): Promise<ProductVersion>;

// server/services/pim/channel-mapper.ts
export interface ChannelResolveContext { product: Product; translations: ProductTranslation[]; overrides: ProductChannelOverride[]; assets: Asset[] }
export function resolveValue(source: string, ctx: ChannelResolveContext): string | null;
export async function validateForChannel(productId: string, channelKey: string): Promise<ValidationIssue[]>;

// server/services/pim/ai-translator.ts
export async function translateProductForChannel(
  productId: string, channelKey: string, targetLocale: string,
  opts?: { idempotencyKey?: string }
): Promise<{ updatedFields: ProductTranslatableField[]; cost: { inputTokens: number; outputTokens: number } }>;

// server/services/dam/asset-uploader.ts
export async function uploadAsset(input: {
  tenantId: string; brandId: string | null; uploadedBy: string;
  filename: string; buffer: Buffer; mimeType: string;
}): Promise<{ assetId: string; jobId: string }>;

// server/services/dam/asset-tagger.ts
export interface DamTaggerAdapter {
  name: string;
  tag(asset: Asset, original: Buffer): Promise<{ tags: string[]; altText: Record<string, string>; focalX?: number; focalY?: number }>;
}
export async function tagAssetWithRetry(assetId: string, idempotencyKey: string): Promise<void>;

// server/services/feed-generator/index.ts
export interface FeedGenerator {
  format: ProductFeedFormat | "klaviyo_jsonl" | "custom_handlebars";
  contentType: string;
  fileExt: string;
  build(feed: ProductFeed, ctx: { tenantId: string; locale: string; currency: string }): AsyncIterable<Buffer>;
}
export function getFeedGenerator(format: string): FeedGenerator;
```

Adapter-grensesnitt for tagging er pluggbart slik at vi kan bytte GPT-4o → Claude vision senere uten å rive ut callsite (samme mønster som `bambuser-adapter.ts`).

## API-endepunkter

Alle muterende admin-kall krever `Idempotency-Key`-header (mønster fra `accounting_sync_log`). Tenant-scope håndheves manuelt i route via `req.tenantContext`.

### Interne admin (`/api/admin/...`)

| Metode | Path | Request | Response | Roller |
|---|---|---|---|---|
| GET | `/api/admin/pim/products` | query: `brandId?, status?, category?, q?, limit, cursor` | `{ items: Product[], nextCursor? }` | alle |
| POST | `/api/admin/pim/products` | `{ brandId, name, category, slug? }` | `{ productId, versionId }` | brand_admin+ |
| GET | `/api/admin/pim/products/:id` | — | `{ product, currentVersion, translations, overrides, assets, variants }` | alle |
| PATCH | `/api/admin/pim/products/:id` | partial product payload | `{ versionId }` (lager ny draft-versjon) | brand_admin+ |
| POST | `/api/admin/pim/products/:id/transitions` | `{ transition: "submit_for_review"\|"approve"\|"publish"\|"reject"\|"archive", reason? }` | `ProductVersion` | rolle-avh. |
| GET | `/api/admin/pim/products/:id/versions` | — | `{ versions: ProductVersion[] }` | alle |
| GET | `/api/admin/pim/products/:id/versions/:vid/diff` | query: `against=current` | `{ patch: JsonPatch[] }` | alle |
| POST | `/api/admin/pim/products/:id/rollback` | `{ targetVersionId }` | `{ versionId }` | org_admin+ |
| POST | `/api/admin/pim/products/:id/variants/generate` | `{ axes: VariantAxis[], skuPattern? }` | `{ created, skipped, total }` | brand_admin+ |
| POST | `/api/admin/pim/products/:id/variants/bulk` | `{ filter, patch, dryRun }` | `{ updated, preview }` | brand_admin+ |
| GET | `/api/admin/pim/translations/:productId` | — | `ProductTranslation[]` | alle |
| POST | `/api/admin/pim/translations/:productId/ai` | `{ channelKey, targetLocale }` | `{ updatedFields, cost }` | brand_admin+ |
| GET | `/api/admin/pim/channel-mappings` | query: `channelKey?` | `ChannelFieldMapping[]` | org_admin+ |
| PUT | `/api/admin/pim/channel-mappings/:id` | `{ rules }` | `ChannelFieldMapping` | org_admin+ |
| GET | `/api/admin/pim/products/:id/validate/:channelKey` | — | `{ issues: ValidationIssue[] }` | alle |
| GET | `/api/admin/pim/feeds` | — | `ProductFeed[]` | org_admin+ |
| POST | `/api/admin/pim/feeds` | `insertProductFeed` | `ProductFeed` | org_admin+ |
| POST | `/api/admin/pim/feeds/:id/rebuild` | — | `{ jobId }` | brand_admin+ |
| GET | `/api/admin/pim/feeds/:id/builds` | — | `ProductFeedBuildLog[]` | alle |
| POST | `/api/admin/dam/assets` | multipart `file`, `brandId?` | `{ assetId, jobId }` | brand_admin+ |
| GET | `/api/admin/dam/assets` | query: `q?, tags?, brandId?, status?, mime?, limit, cursor` | `{ items: Asset[], nextCursor? }` | alle |
| GET | `/api/admin/dam/assets/:id` | — | `{ asset, variants, usedBy: { products, variants, collections } }` | alle |
| POST | `/api/admin/dam/assets/:id/tag` | `{ force? }` | `{ jobId }` | brand_admin+ |
| POST | `/api/admin/dam/assets/:id/regenerate-variants` | `{ labels?: string[] }` | `{ regenerated: number }` | brand_admin+ |
| POST | `/api/admin/dam/assets/:id/remove-background` | — | `{ variantId }` | brand_admin+ |
| POST | `/api/admin/dam/assets/:id/transitions` | `{ transition: "submit"\|"approve"\|"reject", reason? }` | `Asset` | rolle-avh. |
| POST | `/api/admin/dam/assets/:id/attach` | `{ productId?, variantId?, role, position }` | `ProductAsset \| VariantAsset` | brand_admin+ |
| GET | `/api/admin/dam/search/similar/:assetId` | query: `limit=20` | `{ items: { assetId, score }[] }` | alle |

### Public

| Metode | Path | Beskrivelse |
|---|---|---|
| GET | `/feeds/:tenantSlug/:feedSlug.:ext?sig=&exp=` | Public feed (HMAC-signert), `Cache-Control: public, max-age=900` |
| GET | `/api/storefront/v1/products` | Eksisterer — leser fra publisert master + translations |
| GET | `/api/storefront/v1/products/:slug` | Eksisterer — utvides så `gallery` populeres fra `product_assets` (role=gallery, sortert) |

## UI-overflater

Alle admin-sider scopet i `.admin-nerve-scope`, hverdagsnorsk, ingen emojis.

- `/admin/produkter/master` (`client/src/pages/admin/_shell/produkt-master/index.tsx`)
  - Tabell: kolonner Navn, Brand, Kategori, Status, Sist endret, Aktive kanaler. Filterbar på brand/status/kategori/søk. Bulk-velg + "Send til review".
- `/admin/produkter/master/:id` (`detalj.tsx`)
  - Faner: **Grunninfo**, **Attributter** (drevet av `product_attribute_schemas`), **Varianter** (lenker til matrisen), **Oversettelser**, **Kanal-mapping**, **Bilder**, **Versjoner**, **Logg**.
  - Header viser status-pill + transisjons-knapper (gated på rolle), `DiffVisning` mot publisert.
- `/admin/produkter/master/:id/varianter` (`variant-matrise.tsx`)
  - `VariantMatriseTabell` med akse-headere. Hver celle = SKU + pris + lager. Inline-redigering, "Generer manglende kombinasjoner", `BulkEditModal`.
- `/admin/produkter/godkjenninger` (`godkjenninger.tsx`)
  - Inbox for approvers. Kort pr. ventende versjon med diff-snippet, "Godkjenn", "Avvis (krev grunn)".
- `/admin/produkter/feeds` (`feeds.tsx`)
  - Liste over feeds, status-pill (sist bygget, antall items, feil), "Bygg på nytt", "Kopier public URL".
- `/admin/dam/bibliotek` (`bibliotek.tsx`)
  - Grid 4–6 kolonner. Filter: tags-chips, brand, mime, "venter godkjenning", "ubrukte > 90 dager". Drag-drop-opplaster i toppen.
- `/admin/dam/bibliotek/:id` (`asset-detalj.tsx`)
  - Stor preview, metadata-panel (mime/størrelse/dimensjoner), AI-tags som chips (kan slettes/legge til), alt-text pr. locale, "Brukt på"-liste, knapp "Generer AI-tags på nytt", "Fjern bakgrunn".
- `/admin/dam/kolleksjoner` (`kolleksjoner.tsx`)
  - Hierarkisk tre (`asset_collections.parentId`), drag-drop assets inn.

## Avhengigheter

**Kryss-kategori:**
- Forutsetning: A. BaaS (eksponerer PIM som offentlig API for SaaS-tenanter), Multi-tenant fundament (#2294 levert).
- Blokkerer: B. Multi-channel salg (trenger ren master + feeds + channel-mapping), G. Søk + anbefalinger (trenger versjonerte attributter + assets med embeddings).

**Tekniske eksterne (npm + tjenester):**
- `sharp` (har) — bilde-resize/crop/format-konvertering.
- `@imgly/background-removal-node` eller eksisterende `remove-image-background` skill.
- `openai` (har) — `gpt-4o` vision for tagging/alt-text + `text-embedding-3-large` for similarity.
- `@anthropic-ai/sdk` (har) — Claude for høy-kvalitets oversettelser i product copy.
- `fast-xml-parser` — Google Shopping XML-bygging.
- `handlebars` — custom feed-templater.
- `csv-stringify` — Meta Catalog CSV.
- Replit Object Storage (`javascript_object_storage` skill) — original- og variant-lagring.
- `pgvector` — vurderes for embedding-søk i V2 (foreløpig jsonb + cosine i SQL).

## Sprint 0

**S0-1. Feed-generator-skjelett + Google Shopping XML (3 d)**
- Implementer `FeedGenerator`-grensesnitt, registry, `feed-runner.ts` (build → store → log → sign).
- Google Shopping XML-adapter med `g:id, g:title, g:description, g:link, g:image_link, g:availability, g:price, g:gtin, g:brand, g:condition`.
- Public route `/feeds/:tenantSlug/:feedSlug.xml` med HMAC-validering og 900s-cache.
- Akseptanse: feed bygges for én test-tenant, henter < 2 s for 1000 produkter, signering avviser feil sig med 403, items teller riktig.
- Filer: `server/services/feed-generator/{index,google-shopping-xml,feed-runner}.ts`, `server/routes/public-feeds.ts`, `shared/schema/pim.ts` (legg til `productFeedBuildLog`, `customFeedTemplates`).

**S0-2. Variant-matrise-generator + bulk-update (2 d)**
- `expandAxes`, `generateVariantsForProduct`, `bulkUpdateVariants` med dry-run.
- SKU-pattern f.eks. `{productSku}-{size}-{color}` med kollisjons-håndtering.
- Akseptanse: 3 akser × 4 verdier = 64 varianter generert; re-kjøring oppretter ikke duplikater; bulk-pris-update treffer kun matchende `axisValues`; dry-run returnerer preview uten DB-skrive.
- Filer: `server/services/pim/variant-matrix.ts`, `server/routes/admin-pim.ts` (variants-endepunkter).

**S0-3. Approval-state-maskin (2 d)**
- `transition()` med rolle-gate (`brand_admin` for submit, `org_admin`/`pim_approver` for approve/publish), event-log til `product_version_events`, validering av `productAttributeSchemas` ved submit.
- Akseptanse: ulovlige transisjoner returnerer 409; rolle-gate avviser 403; event-rad skrives med actor; `published`-transisjon oppdaterer `products.currentVersionId` + `masterStatus`.
- Filer: `server/services/pim/approval-workflow.ts`, `server/routes/admin-pim.ts`.

**S0-4. DAM-uploader + Sharp-variant-pipeline (3 d)**
- Multipart-mottak, opplast original til Object Storage, generer `thumb/medium/full/square-1080/og-image` i WebP+AVIF, skriv `asset_variants`-rader.
- Akseptanse: 5 MB JPG → 6 varianter på < 4 s P95 lokalt; original bevart; `assets.status` går `processing→ready`; feilet variant logger `asset_tag_jobs.lastError` uten å sette hele asset til `failed`.
- Filer: `server/services/dam/{asset-uploader,asset-variant-pipeline}.ts`, `server/routes/admin-dam.ts`.

**S0-5. AI-tagging-worker (GPT-4o vision) (2 d)**
- Queue via `asset_tag_jobs` (idempotency-key = `assetId + model + version`), worker poller hvert 10. s.
- Skriver `aiTags`, `altTextTranslations: { nb, en }`, `focalX/focalY`. Retry 3× med eksponentiell backoff; feil etter 3 forsøk → `status='error'` + `lastError`.
- Akseptanse: jobb idempotent på re-trigger; tags ≥ 3 stk; alt-text begge språk ikke-tom; budget-cap (timeout 20 s, abort > 30k tokens) håndhevet.
- Filer: `server/services/dam/asset-tagger.ts`, `server/scheduler/asset-tag-worker.ts`.

**S0-6. Channel-mapping resolver + validator (2 d)**
- `resolveValue(source, ctx)` for `master.<f>`, `translation.<l>.<f>`, `attribute.<k>`, `asset.<role>.url`. `validateForChannel` returnerer issues for required-felt som mangler kilde.
- Akseptanse: 90% av Google Shopping-required-felt resolver fra default-mapping på en kanonisk test-product; validator rapporterer manglende `gtin` med severity=`error`; resultater cacher i 60 s pr. produkt+kanal.
- Filer: `server/services/pim/channel-mapper.ts`, integrasjon i `google-shopping-xml.ts`.

**S0-7. Admin-UI: produkt-detalj + variant-matrise (3 d)**
- Sider `/admin/produkter/master`, `/admin/produkter/master/:id`, `/admin/produkter/master/:id/varianter`.
- TanStack Query mot nye admin-routes, shadcn `Table` + `Sheet` for bulk-edit, `DiffVisning` for pre-submit.
- Akseptanse: kan opprette draft, redigere felter, generere matrise, sende til review; rolle-gate skjuler approve-knapp for `brand_admin`; oversettelses-fane viser `source: ai` med varseltrekant.
- Filer: `client/src/pages/admin/_shell/produkt-master/{index,detalj,variant-matrise}.tsx`, `client/src/components/admin/pim/*`.

**S0-8. Approval-inbox + DAM-bibliotek MVP (2 d)**
- `/admin/produkter/godkjenninger` viser ventende versjoner med diff og knapper.
- `/admin/dam/bibliotek` viser grid + filter + uploader, asset-detalj-modal med AI-tags + "Brukt på".
- Akseptanse: approver ser kun rader for sin org; uploader trigger AI-tag-jobb; "Brukt på" viser produkter+varianter; sletting krever bekreftelse hvis assetet er i bruk.
- Filer: `client/src/pages/admin/_shell/produkt-master/godkjenninger.tsx`, `client/src/pages/admin/_shell/dam/{bibliotek,asset-detalj}.tsx`, `client/src/components/admin/dam/*`.

## Milepæler

| Milepæl | Innhold | Estimat |
|---|---|---|
| **MVP** | Sprint 0 ferdig: variant-matrise + DAM grunnlag + AI-tagging + Google Shopping feed + approval state-maskin + admin-UI for master/varianter/godkjenninger/bibliotek. | 4 uker |
| **V1** | Versjonering med diff/rollback, `product_translations` med Claude-oversetter pr. kanal, `product_channel_overrides`-UI, `productAttributeValidations` med required-rapport pr. kanal, "Brukt på"-cleanup-policy (90 d soft-delete + hard-delete-knapp). | 3 uker |
| **V2** | Meta Catalog CSV + Klaviyo JSONL feeds, channel-mapping-editor i admin, smart-cropping focal-point-UI, asset-similarity-søk via embeddings (jsonb cosine), bakgrunns-fjerning som on-demand variant. | 3 uker |
| **V3** | Custom Handlebars feed-builder med live-preview, Amazon-adapter (channel-mapping + AI-oversetter prompt-pakke), pgvector-migrering for asset-search, 3D/spin360-asset-håndtering i DAM, public PIM-API (`/api/public/v1/pim/*`) under BaaS. | 4 uker |

## Risiko + åpne valg

1. **Asset-storage-vekst.** Multi-tenant DAM kan vokse mange GB/dag. *Tiltak*: lifecycle-policy som arkiverer (kun behold `thumb`+`medium`) for assets uten attach > 90 d; admin-rapport "ubrukte > 90 d"; per-tenant storage-budsjett-varsel ved 80%.
2. **AI-kostnad og latens.** GPT-4o vision koster og kan være tregt ved bulk-import. *Tiltak*: batch-jobber utenfor prime-time; budget-cap pr. tenant pr. dag (mønster fra Autopilot 50 000 øre/kjøring); fallback til regel-basert tag (mime + EXIF) merket `aiTaggedAt: null` så vi vet å re-kjøre.
3. **Drizzle-rename-blokkeringer.** Hvis vi må endre kolonne-navn (f.eks. på `product_variants.priceOre`) blokkerer drizzle-kit. *Tiltak*: alltid additiv migrasjon (legg til ny kolonne, dual-write, drop gammel etter soak), konsistent med Task #1882-mønster.
4. **Channel-mapping skjør pr. marketplace.** Amazon endrer required-felt jevnlig. *Tiltak*: `channelFieldMappings` versjoneres pr. tenant; UI viser "sist verifisert mot Amazon spec YYYY-MM-DD"; integration-test mot kanonisk test-feed nattlig.
5. **Approval-rolle "pim_approver" finnes ikke ennå.** *Tiltak*: gjenbruk `org_admin` for V1 og legg til `pim_approver` som ny tenant-rolle i `shared/permissions.ts` i V2 (ikke-brytende — kun additiv enum-utvidelse).
6. **Idempotency på AI-tag-jobber.** Re-trigger må ikke dobbel-fakturere OpenAI. *Tiltak*: `asset_tag_jobs.idempotencyKey = sha256(assetId + model + originalUrl)`; UNIQUE-indeks; worker hopper over `done`-jobber.
7. **Tenant-bleed via assets.** En operator kan i teorien attache et asset fra annen tenant. *Tiltak*: `attach`-route validerer `assets.tenantId === req.tenantContext.tenantId` (samme mønster som `brandBelongsToTenant`).
8. **Cache-invalidering ved publisering.** Storefront cacher produkter; ny versjon må invalidere `storefront-list-cache` + per-front product-cache. *Tiltak*: `publishVersion` emitter event over `CACHE_TRANSPORT=postgres-notify` til `SharedCache.invalidate("product:" + productId)`.

## Performance/skaleringsbudsjett

**Latens-mål (P50 / P95):**
- `GET /api/admin/pim/products` (50 rader, med joins): 80 ms / 250 ms.
- `GET /api/admin/pim/products/:id` (full payload + 30 varianter + 12 assets): 120 ms / 350 ms.
- `POST .../variants/generate` (3 akser × 4 verdier = 64 varianter): 200 ms / 600 ms.
- `POST /api/admin/dam/assets` (5 MB JPG → 6 varianter, synkron del): 350 ms / 900 ms returnerer `{assetId, jobId}`; tagging-jobb selv kjører async.
- AI-tag-jobb (GPT-4o vision): 2.5 s / 8 s pr. asset, timeout 20 s.
- `GET /feeds/:tenantSlug/:feedSlug.xml` (cache-hit): 20 ms / 60 ms. Cache-miss (1000 produkter): 800 ms / 2.5 s.
- `validateForChannel`: 30 ms / 120 ms (pr. produkt+kanal med 60 s cache).

**Throughput:**
- Feed-rebuild: 4 parallelle workers × 1 feed/30 s = 8/min sustained, 50 produkter/s pr. worker for Google Shopping.
- AI-tag-worker: 2 parallelle × ~12 jobs/min = 24 tags/min sustained med GPT-4o (rate-limited av OpenAI tier).
- Asset-upload: 20 samtidige uploads, 100 uploads/min sustained pr. node.
- Variant-matrise bulk-update: 5000 varianter på < 5 s i én transaksjon.

**Lagrings-vekst-prognose (12 mnd, 10 SaaS-tenanter, 1000 SKU/tenant gj.snitt):**
- `products`: ~10 000 rader, ~5 MB (eksisterer).
- `product_variants`: 10 000 × 8 varianter = 80 000 rader, ~30 MB.
- `product_versions`: 80 000 versjoner (8/produkt/år) × ~6 KB payload = ~470 MB.
- `product_translations`: 10 000 × 4 locales × 5 fields = 200 000 rader, ~50 MB.
- `product_channel_overrides`: ~80 000 rader, ~20 MB.
- `assets`: 100 000 rader (10/produkt), ~50 MB metadata. Object storage: 100 000 × ~3 MB original = ~300 GB; varianter ~150 GB.
- `asset_variants`: 600 000 rader, ~150 MB.
- `asset_embeddings`: 100 000 × 1536-d float32 = ~600 MB i jsonb (motiverer pgvector i V3).
- `asset_tag_jobs`: ~100 000 + retries, prunes 30 d → steady-state ~10 000 rader.
- `product_feed_build_log`: 8 feeds × 48/dag × 365 = ~140 000 rader/år, prunes etter 90 d → ~35 000 rader steady-state.

Total DB-vekst første år: ~1.5 GB strukturert + ~450 GB Object Storage. Postgres holder uten partisjonering inntil 5×; assets-tabellen vurderes partisjonert pr. `tenant_id` ved >1M rader.
