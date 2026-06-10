# D. B2B-funksjonalitet

## Status pr. mai 2026

**Levert:**
- **D1 + D3 Pris-resolver (unified)** — Tasks #2375, #2410, #2411, #2412 MERGED. `unified_price_lists` (+ `_items`, `_assignments`) er nå én sannhetskilde for B2C/B2B/abo/kampanje/wholesale. Resolver `resolveUnifiedPrice` i `server/services/profit-engine/price-resolver.ts`: kontrakt > assignment-eligible liste > beste linje (variant-eksakt > generisk, høyeste matchende `min_quantity`, fulfillment + cycle-index-filter) > listens `default_discount_pct`. Pricing-rules hektes på resultatet. Bak `UNIFIED_PRICING_ENABLED`-flagg (default OFF). Migrasjons-script `scripts/migrate-price-lists-to-unified.ts`. **Legacy `price_lists`/`b2b_price_lists` slettet** i #2412.
- **D4 Kreditt-vilkår + sjekk** — Task #2377 MERGED. Bisnode-adapter + Experian/Lindorff-skjelett (env-prefix-pattern, ingen secrets i DB). `b2b_credit_provider_config` styrer provider-valg pr. tenant. `credit_checks`-tabell med cache-TTL (30d ekte / 1t stub / 5min `not_configured`). `evaluateCreditForOrder` bruker `min(business_accounts.creditLimitOre, latestCheck.recommendedLimitOre)` — provider kan stramme inn, aldri utvide. Override-policy: `manual` aldri kjørbar, `stub` kun i dev/test. Audit-logger på alle sjekker (også cache-treff merket `fromCache=true`). Se `docs/architecture/b2b-credit.md`.
- **Profit Engine fase 1–3** (#2372, #2373, #2374) — kost-stack-kalkulator, faktisk margin-snapshot pr. ordre i `orders_actual_economics` (recompute ved fulfillment/return, marketing CAC fra `ad_spend`), LTV/kampanje-tak/B2B-tilbuds-bygger. Leverer det økonomiske fundamentet RFQ-flyten (D5) og volum-trapper (D6) trenger.
- **Tripletex ekte API** (#2376) — token-cache, retries med backoff, idempotens via `accounting_sync_log`. Klargjør for B2B-faktura-checkout med riktige bilag.

**Gjenstår:**
- D1 Volum-rabatter (kjøp 100+ → -10%) — datamodell finnes, mangler UI/policy
- D2 Bedriftskontoer-UI + felles handlevogn + kjøps-godkjenningsflyt (datamodellen `business_accounts`/`business_users`/`purchase_approvals` finnes)
- D3 Multi-currency i pris-listene (NOK kun i dag)
- D5 RFQ → Quote → Order full flyt med PDF-utsending og kunde-aksept
- D6 Kontrakts-priser (volum-trapper med årlig tracking + auto-justering)
- Forfalls-pipeline (purring 1-2-3 + inkasso-eksport)
- B2B-faktura-checkout-variant (faktura-only, ingen kort)

## Mål + verdi

B2B-vertikalen krever helt andre mekanismer enn B2C: kundespesifikke avtalepriser, bedriftskontoer med flere innkjøpere og godkjenningsflyt, faktura-betingelser (NET 30/60/90), tilbudsmotor (RFQ → Quote → Order) og kontrakts-priser med volumtrapper. Verdien er at samme MatrixCORE-tenant kan selge B2C og B2B side-om-side med høy gjennomsnitts-ordre, lengre kundeforhold og automatisert kreditt-håndtering. Resterende leveranser tetter gapet mellom resolver/credit-fundamentet (allerede levert) og en faktisk salgbar B2B-flyt admin og kunder kan bruke ende-til-ende.

## Funksjoner

### D1. Kundespesifikke priser + volum-rabatter (UI + policy)

- Admin-UI for `unified_price_lists` med "B2B"-preset (channel=`b2b`, currency-velger, tenant/org/brand-scope, prioritet 1–100).
- Volum-trapper i samme list-item via `min_quantity` (eksisterer i skjema). UI viser trapp-tabell (qty → pris i kundens valuta + automatisk margin-indikator fra Profit Engine).
- Kampanje-overlay: campaign-channel-lister kjører oppå B2B-priser, men `pricingRules`-output blokkerer publisering hvis margin-floor brytes (Task #2374-hekting).
- Bulk-import via CSV (kolonner: `sku, variant_sku, min_quantity, price_ore, currency, fulfillment_method`) med dry-run-diff mot eksisterende rader.
- Diff-historikk pr. liste (event-sourced: `unified_price_list_audit` ny tabell, immutable append-only).

### D2. Bedriftskontoer (én konto, flere innkjøpere, godkjenning)

- `business_accounts` knyttes til `tenant_id` + valgfri `organization_id` (selger-org). Felter: `name`, `org_number`, `country_code`, `billing_address`, `delivery_addresses[]`, `credit_limit_ore`, `payment_terms_days` (14/30/60/90), `default_currency`, `pricing_segment_keys[]`, `status` (`active`/`suspended`/`closed`).
- `business_users` med roller: `account_admin` (kan invitere + godkjenne alle beløp), `purchaser` (kan handle, krever godkjenning over `can_approve_above_ore`), `viewer` (kun lesing/historikk).
- Kjøps-godkjenning: `purchase_approvals` opprettes når en ordre fra `purchaser` overstiger godkjenningsgrensen. Status: `pending`/`approved`/`rejected`/`expired` (24t TTL). Ved `pending` parkeres ordren med `payment_status='awaiting_approval'` og lagerreservasjon holdes.
- Felles handlevogn pr. konto via `business_account_carts` (delt liste, hvilken som helst innkjøper kan legge til/fjerne, optimistisk lås på siste-endrer).
- Felles ordre-historikk + filtre i kunde-portalen (innkjøper, avdeling, kostnadssted via PO-ref).

### D3. Multi-currency pris-listener (NOK/EUR/USD)

- `currency_rates`-tabell med daglig sync mot Norges Bank (`https://data.norges-bank.no/api/data/EXR.B.{CCY}.NOK.SP`).
- Resolver-utvidelse: `resolveUnifiedPrice` returnerer pris i listens `currency`. Når kallere ber om annen valuta: konverter via siste rate + lagre `display_currency` på ordre (matcher Task #828/#829-mønster).
- Pris-presentasjon i fronten via `Theme`-utvidelse (kunde velger visningsvaluta) — bokført currency forblir listens.
- Cron-jobb i `server/scheduler/currency-sync.ts` (kjører 06:00 UTC, idempotent på `(rate_date, base, quote)`).

### D4. Kreditt-vilkår + faktura-betingelser (forfalls-pipeline)

- `payment_terms_days` på account brukes til å sette `due_at = invoice_issued_at + days` ved B2B-faktura-checkout.
- Forfalls-pipeline: `dunning_runs` + `dunning_steps` (1: påminnelse +0d, 2: purring +14d med gebyr, 3: inkasso-varsel +28d, 4: inkasso-eksport +42d).
- Auto-blokk via `evaluateCreditForOrder` (allerede levert) — ny hook i checkout-pipeline returnerer `403 credit_blocked` med årsak.
- Inkasso-eksport-adapter: pluggbar grensesnitt mot Lindorff/Visma (CSV/SFTP MVP, REST senere).
- B2B-faktura-checkout-variant: `mode='b2b_invoice'` i checkout-pipeline, hopper over PSP, oppretter `payment` med `provider='invoice'`, status `pending`, og kjører Tripletex `pushJournal`-hook.

### D5. Tilbudsmotor (RFQ → Quote → Order)

- Kunde sender RFQ via produktside ("Be om tilbud"-knapp) eller via portal-skjema. Linjer + ønsket leveringsdato + kommentar.
- `rfq_requests` (status: `new`/`assigned`/`quoted`/`won`/`lost`/`expired`).
- Selger får varsel (`notifications` + e-post via Resend), åpner RFQ-detalj, ser kundens hele B2B-historikk + Profit Engine-anbefaling pr. linje.
- Lager `quotes` (referanse til RFQ + linje-tabell `quote_lines` med `unit_price_ore`, `discount_pct`, `cogs_ore_snapshot`, `margin_pct_snapshot`).
- Send tilbud → genererer PDF (Puppeteer) + e-post med signert kunde-lenke (`/portal/quotes/<token>`). Status: `draft`/`sent`/`viewed`/`accepted`/`expired`/`rejected`.
- Aksept → `quotes.accepted_at` settes + auto-konvertering til ordre via `convertQuoteToOrder()`. **RFQ-resultat lagres samtidig som `unified_price_lists`-rad med `legacy_source='rfq'`** og assignment til `business_account_id` — slik at gjenkjøp av samme linjer treffer prisen via standard resolver.

### D6. Kontrakts-priser (volum-trapper med årlig tracking)

- `contract_pricing_agreements` (eksisterer fra Profit Engine fase 3). Utvides med `tracking_period` (`calendar_year`/`rolling_12m`), `current_volume`, `commitment_volume`, `auto_adjust_mode` (`forward_only`/`year_end_credit_note`).
- Volum-tracker: hver fakturert linje på avtalen øker `current_volume` (idempotent på `order_id`).
- Når kunde krysser et trinn: varsel til selger + automatisk justering av fremtidige ordrer (eller credit note ved årsslutt for `year_end_credit_note`).
- Renewal-flyt: 60 dager før utløp opprettes "fornyelse"-task med Profit Engine-anbefaling for nye trinn basert på faktisk volum.

## Datamodell

Alle nye tabeller har `tenant_id` (FK til `tenants`, cascade), `organization_id` der det gir mening, indeks på tenant + status. Pris-felter med `_ore`-suffiks lagres som ØRE.

```ts
// shared/schema/b2b-accounts.ts
export const businessAccounts = pgTable("business_accounts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  organizationId: varchar("organization_id").references(() => organizations.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  orgNumber: text("org_number"),
  countryCode: text("country_code").notNull().default("NO"),
  billingAddress: jsonb("billing_address").default(sql`'{}'::jsonb`),
  deliveryAddresses: jsonb("delivery_addresses").default(sql`'[]'::jsonb`),
  defaultCurrency: text("default_currency").notNull().default("NOK"),
  creditLimitOre: integer("credit_limit_ore").notNull().default(0),
  paymentTermsDays: integer("payment_terms_days").notNull().default(30),
  pricingSegmentKeys: text("pricing_segment_keys").array().default(sql`'{}'::text[]`),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("ba_tenant_idx").on(t.tenantId),
  uniqueIndex("ba_tenant_orgnr_uq").on(t.tenantId, t.orgNumber),
  index("ba_status_idx").on(t.status),
]);

export const businessUsers = pgTable("business_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  businessAccountId: varchar("business_account_id").notNull()
    .references(() => businessAccounts.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id").notNull(),  // FK til customers
  role: text("role").notNull().default("purchaser"), // account_admin|purchaser|viewer
  canApproveAboveOre: integer("can_approve_above_ore"),
  invitedBy: varchar("invited_by"),
  invitedAt: timestamp("invited_at"),
  acceptedAt: timestamp("accepted_at"),
  revokedAt: timestamp("revoked_at"),
}, (t) => [
  uniqueIndex("bu_account_customer_uq").on(t.businessAccountId, t.customerId),
  index("bu_tenant_idx").on(t.tenantId),
  index("bu_customer_idx").on(t.customerId),
]);

export const purchaseApprovals = pgTable("purchase_approvals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  businessAccountId: varchar("business_account_id").notNull(),
  orderId: varchar("order_id").notNull(),
  amountOre: integer("amount_ore").notNull(),
  currency: text("currency").notNull().default("NOK"),
  requestedByUserId: varchar("requested_by_user_id").notNull(),
  approverUserId: varchar("approver_user_id"),
  status: text("status").notNull().default("pending"), // pending|approved|rejected|expired
  decisionComment: text("decision_comment"),
  requestedAt: timestamp("requested_at").defaultNow().notNull(),
  decidedAt: timestamp("decided_at"),
  expiresAt: timestamp("expires_at").notNull(),
}, (t) => [
  index("pa_tenant_status_idx").on(t.tenantId, t.status),
  index("pa_account_idx").on(t.businessAccountId),
  uniqueIndex("pa_order_uq").on(t.orderId),
]);
```

```ts
// shared/schema/b2b-rfq.ts
export const rfqRequests = pgTable("rfq_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  organizationId: varchar("organization_id"),
  brandId: varchar("brand_id"),
  frontId: varchar("front_id"),
  businessAccountId: varchar("business_account_id"),
  customerId: varchar("customer_id"),
  contactEmail: text("contact_email").notNull(),
  contactPhone: text("contact_phone"),
  desiredDeliveryAt: timestamp("desired_delivery_at"),
  comment: text("comment"),
  status: text("status").notNull().default("new"), // new|assigned|quoted|won|lost|expired
  assignedToUserId: varchar("assigned_to_user_id"),
  source: text("source").notNull().default("portal"), // portal|product_page|email|api
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("rfq_tenant_status_idx").on(t.tenantId, t.status),
  index("rfq_account_idx").on(t.businessAccountId),
  index("rfq_assignee_idx").on(t.assignedToUserId),
]);

export const rfqLines = pgTable("rfq_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  rfqId: varchar("rfq_id").notNull().references(() => rfqRequests.id, { onDelete: "cascade" }),
  productId: varchar("product_id"),
  variantId: varchar("variant_id"),
  sku: text("sku"),
  productName: text("product_name"),
  quantity: integer("quantity").notNull(),
  notes: text("notes"),
}, (t) => [index("rfql_rfq_idx").on(t.rfqId)]);

export const quotes = pgTable("quotes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  rfqId: varchar("rfq_id").references(() => rfqRequests.id, { onDelete: "set null" }),
  businessAccountId: varchar("business_account_id"),
  customerId: varchar("customer_id"),
  quoteNumber: text("quote_number").notNull(),
  currency: text("currency").notNull().default("NOK"),
  subtotalExVatOre: integer("subtotal_ex_vat_ore").notNull().default(0),
  vatTotalOre: integer("vat_total_ore").notNull().default(0),
  totalIncVatOre: integer("total_inc_vat_ore").notNull().default(0),
  marginPctSnapshot: integer("margin_pct_snapshot"),
  status: text("status").notNull().default("draft"), // draft|sent|viewed|accepted|rejected|expired
  validUntil: timestamp("valid_until").notNull(),
  publicAccessToken: text("public_access_token").notNull().unique(),
  pdfUrl: text("pdf_url"),
  sentAt: timestamp("sent_at"),
  viewedAt: timestamp("viewed_at"),
  acceptedAt: timestamp("accepted_at"),
  rejectedAt: timestamp("rejected_at"),
  convertedOrderId: varchar("converted_order_id"),
  resultPriceListId: varchar("result_price_list_id"), // FK til unified_price_lists når akseptert
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("q_tenant_number_uq").on(t.tenantId, t.quoteNumber),
  index("q_status_idx").on(t.status),
  index("q_account_idx").on(t.businessAccountId),
]);

export const quoteLines = pgTable("quote_lines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  quoteId: varchar("quote_id").notNull().references(() => quotes.id, { onDelete: "cascade" }),
  productId: varchar("product_id"),
  variantId: varchar("variant_id"),
  sku: text("sku"),
  productName: text("product_name").notNull(),
  quantity: integer("quantity").notNull(),
  unitPriceOre: integer("unit_price_ore").notNull(),
  discountPct: integer("discount_pct").notNull().default(0),
  lineTotalExVatOre: integer("line_total_ex_vat_ore").notNull(),
  cogsOreSnapshot: integer("cogs_ore_snapshot"),
  marginPctSnapshot: integer("margin_pct_snapshot"),
  position: integer("position").notNull().default(0),
}, (t) => [index("ql_quote_idx").on(t.quoteId)]);
```

```ts
// shared/schema/b2b-currency.ts
export const currencyRates = pgTable("currency_rates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  baseCurrency: text("base_currency").notNull(),  // f.eks. EUR
  quoteCurrency: text("quote_currency").notNull().default("NOK"),
  rate: numeric("rate", { precision: 18, scale: 8 }).notNull(),
  rateDate: date("rate_date").notNull(),
  source: text("source").notNull().default("norges-bank"),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("cr_pair_date_uq").on(t.baseCurrency, t.quoteCurrency, t.rateDate),
  index("cr_date_idx").on(t.rateDate.desc()),
]);
```

```ts
// shared/schema/b2b-dunning.ts
export const dunningRuns = pgTable("dunning_runs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  businessAccountId: varchar("business_account_id").notNull(),
  invoiceId: varchar("invoice_id").notNull(),
  currentStep: integer("current_step").notNull().default(0), // 0..4
  status: text("status").notNull().default("active"), // active|paused|resolved|escalated
  resolvedAt: timestamp("resolved_at"),
  escalatedAt: timestamp("escalated_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("dr_tenant_status_idx").on(t.tenantId, t.status),
  uniqueIndex("dr_invoice_uq").on(t.invoiceId),
]);

export const dunningSteps = pgTable("dunning_steps", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  runId: varchar("run_id").notNull().references(() => dunningRuns.id, { onDelete: "cascade" }),
  step: integer("step").notNull(),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
  channel: text("channel").notNull(), // email|sms|letter|collection
  feeOre: integer("fee_ore").notNull().default(0),
  idempotencyKey: text("idempotency_key").notNull(),
}, (t) => [
  uniqueIndex("ds_idem_uq").on(t.idempotencyKey),
  index("ds_run_idx").on(t.runId),
]);
```

```ts
// shared/schema/unified-pricing.ts (utvidelse — tilføyelse til eksisterende)
// Audit-tabell for prisliste-endringer (event-sourced).
export const unifiedPriceListAudit = pgTable("unified_price_list_audit", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull(),
  priceListId: varchar("price_list_id").notNull(),
  action: text("action").notNull(), // create|update|delete|item_change|assign|unassign
  diff: jsonb("diff").notNull(),
  actingUserId: varchar("acting_user_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("upla_audit_list_idx").on(t.priceListId, t.createdAt.desc()),
  index("upla_audit_tenant_idx").on(t.tenantId, t.createdAt.desc()),
]);
```

## Kode-arkitektur

Filstier (alle nye filer; resolver/credit-tjenester eksisterer fra før).

```
server/services/b2b/
  business-accounts.ts        // CRUD + invitasjon + rolle-mutasjoner
  purchase-approvals.ts       // opprett, godkjenn/avvis, expire-jobb
  rfq-service.ts              // mottak, tildeling, statusovergang
  quotes-service.ts           // opprett, send, aksept, konverter
  quote-pdf-renderer.ts       // Puppeteer-basert PDF
  contract-tracker.ts         // volum-tracking + tier-cross-events
  dunning-service.ts          // dunning-step orchestrering
  invoice-checkout.ts         // mode='b2b_invoice'
  rfq-to-pricelist.ts         // skaper unified_price_lists med legacy_source='rfq'
server/services/currency/
  norges-bank-adapter.ts      // pluggbar adapter
  currency-sync.ts            // daglig cron
  rate-cache.ts               // SharedCache-koblet
server/scheduler/
  dunning-jobs.ts             // cron: kjør neste step på alle aktive runs
  currency-jobs.ts            // cron: 06:00 sync
  approval-expire-jobs.ts     // cron: marker pending → expired etter TTL
server/routes/
  admin-b2b-accounts.ts
  admin-b2b-quotes.ts
  admin-b2b-rfq.ts
  admin-b2b-pricing.ts
  admin-b2b-dunning.ts
  storefront-b2b-portal.ts    // kunde-portal-endepunkter
  public-b2b-quotes.ts        // tokenbasert kunde-aksept
client/src/pages/admin/_shell/
  b2b/Bedriftskontoer.tsx
  b2b/BedriftskontoDetalj.tsx
  b2b/Tilbud.tsx
  b2b/TilbudsBygger.tsx
  b2b/RfqInnboks.tsx
  b2b/Prislister.tsx
  b2b/KontraktsPriser.tsx
  b2b/Forfall.tsx
  b2b/Godkjenninger.tsx
client/src/components/admin/b2b/
  AccountUsersTable.tsx
  CreditPanel.tsx
  QuoteLineEditor.tsx
  PricingTierEditor.tsx
  DunningTimeline.tsx
  CurrencyPicker.tsx
shared/schema/
  b2b-accounts.ts
  b2b-rfq.ts
  b2b-currency.ts
  b2b-dunning.ts
```

Kjerne-funksjons-signaturer (TypeScript):

```ts
// server/services/b2b/business-accounts.ts
export async function createBusinessAccount(input: {
  tenantId: string; organizationId?: string; name: string;
  orgNumber?: string; defaultCurrency?: string; paymentTermsDays?: number;
  creditLimitOre?: number; createdByUserId: string;
}): Promise<BusinessAccount>;

export async function inviteBusinessUser(input: {
  tenantId: string; businessAccountId: string; email: string;
  role: "account_admin" | "purchaser" | "viewer";
  canApproveAboveOre?: number; invitedByUserId: string;
}): Promise<BusinessUser>;

// server/services/b2b/purchase-approvals.ts
export async function evaluateApprovalRequirement(input: {
  businessAccountId: string; requestingUserId: string; orderTotalOre: number;
}): Promise<{ required: boolean; approverUserId: string | null; reason: string }>;

export async function decideApproval(input: {
  approvalId: string; deciderUserId: string;
  decision: "approved" | "rejected"; comment?: string;
}): Promise<PurchaseApproval>;

// server/services/b2b/rfq-service.ts
export async function submitRfq(input: {
  tenantId: string; frontId?: string; businessAccountId?: string;
  contactEmail: string; lines: Array<{ productId?: string; sku?: string; quantity: number }>;
  desiredDeliveryAt?: Date; comment?: string; idempotencyKey: string;
}): Promise<RfqRequest>;

export async function assignRfq(rfqId: string, userId: string): Promise<void>;

// server/services/b2b/quotes-service.ts
export async function createQuoteFromRfq(rfqId: string, createdByUserId: string): Promise<Quote>;

export async function sendQuote(input: {
  quoteId: string; recipientEmail: string; senderUserId: string;
  idempotencyKey: string;
}): Promise<{ pdfUrl: string; portalUrl: string }>;

export async function acceptQuoteByToken(input: {
  token: string; ipAddress: string; userAgent: string;
}): Promise<{ quote: Quote; orderId: string; priceListId: string }>;

export async function convertQuoteToOrder(quoteId: string): Promise<{ orderId: string }>;

// server/services/b2b/rfq-to-pricelist.ts
export async function materializeQuoteAsPriceList(quote: Quote): Promise<{
  priceListId: string; assignmentId: string;
}>;

// server/services/b2b/contract-tracker.ts
export async function recordContractVolumeForOrder(orderId: string): Promise<void>;
export async function evaluateTierCrossing(contractId: string): Promise<{
  newTier?: ContractTier; deltaOre: number; action: "forward_only" | "credit_note";
}>;

// server/services/b2b/dunning-service.ts
export async function advanceDunningStep(runId: string): Promise<DunningStep | null>;
export async function exportToCollection(runId: string): Promise<{ exportRef: string }>;

// server/services/currency/currency-sync.ts
export async function syncDailyRates(date?: Date): Promise<{ inserted: number; skipped: number }>;
export async function convertOre(input: {
  amountOre: number; from: string; to: string; date?: Date;
}): Promise<number>;

// Adapter-pattern (matcher bambuser/tiktok-publisher-stilen)
export interface CurrencyRateAdapter {
  readonly key: string;          // 'norges-bank'
  fetchRates(date: Date, pairs: Array<{ base: string; quote: string }>): Promise<
    Array<{ base: string; quote: string; rate: number; rateDate: string }>
  >;
}

export interface CollectionAgencyAdapter {
  readonly key: string;          // 'lindorff' | 'visma'
  exportInvoice(input: {
    tenantId: string; invoiceId: string; businessAccount: BusinessAccount;
    overdueOre: number; dueDate: Date;
  }): Promise<{ externalRef: string; acceptedAt: Date }>;
}
```

Idempotens-mønster: `sendQuote`, `advanceDunningStep`, `materializeQuoteAsPriceList`, `convertQuoteToOrder` og `exportToCollection` krever `idempotency_key` lagret i en dedikert `b2b_idempotency_log`-tabell (samme stil som `accounting_sync_log` i Tripletex #2376).

## API-endepunkter

Alle admin-endepunkter er bak `tenantScopeMiddleware` + rolle-sjekk (`tenant_owner`/`org_admin`/`operator` for skrive; `read_only` for `GET`). Public-endepunkter er per-front via `front-resolver`.

### Admin

| Metode | Path | Request (Zod) | Response |
|---|---|---|---|
| `GET` | `/api/admin/b2b/accounts` | `?status&search&page&pageSize` | `{ accounts: BusinessAccount[]; total }` |
| `POST` | `/api/admin/b2b/accounts` | `{ name, orgNumber?, defaultCurrency?, paymentTermsDays?, creditLimitOre? }` | `BusinessAccount` |
| `GET` | `/api/admin/b2b/accounts/:id` | — | `{ account, users[], openQuotes, outstandingOre, latestCredit }` |
| `PATCH` | `/api/admin/b2b/accounts/:id` | partial fields | `BusinessAccount` |
| `POST` | `/api/admin/b2b/accounts/:id/users` | `{ email, role, canApproveAboveOre? }` | `BusinessUser` |
| `DELETE` | `/api/admin/b2b/accounts/:id/users/:userId` | — | `204` |
| `POST` | `/api/admin/b2b/accounts/:id/credit-check` | `{ forceRefresh?, provider? }` | `CreditCheckResult` |
| `GET` | `/api/admin/b2b/approvals?status=pending` | — | `{ approvals[] }` |
| `POST` | `/api/admin/b2b/approvals/:id/decide` | `{ decision: "approved"|"rejected", comment? }` | `PurchaseApproval` |
| `GET` | `/api/admin/b2b/rfq` | `?status&assignee&page` | `{ rfq[] }` |
| `POST` | `/api/admin/b2b/rfq/:id/assign` | `{ userId }` | `RfqRequest` |
| `POST` | `/api/admin/b2b/rfq/:id/quote` | — (genererer draft fra linjene) | `Quote` |
| `GET` | `/api/admin/b2b/quotes` | `?status&accountId&page` | `{ quotes[] }` |
| `POST` | `/api/admin/b2b/quotes` | `{ businessAccountId, lines[], validUntil, currency }` | `Quote` |
| `PATCH` | `/api/admin/b2b/quotes/:id` | partial (lines, validUntil) | `Quote` |
| `POST` | `/api/admin/b2b/quotes/:id/send` | `{ recipientEmail, idempotencyKey }` (header) | `{ pdfUrl, portalUrl }` |
| `POST` | `/api/admin/b2b/quotes/:id/convert` | — | `{ orderId }` |
| `GET` | `/api/admin/b2b/pricing/lists` | `?channel=b2b` | `UnifiedPriceList[]` |
| `POST` | `/api/admin/b2b/pricing/lists` | `{ name, currency, channel, items[], assignments[] }` | `UnifiedPriceList` |
| `POST` | `/api/admin/b2b/pricing/lists/:id/import` | CSV multipart | `{ inserted, updated, skipped }` |
| `GET` | `/api/admin/b2b/contracts` | `?accountId` | `ContractPricingAgreement[]` |
| `POST` | `/api/admin/b2b/contracts/:id/recompute` | — | `{ currentVolume, deltas[] }` |
| `GET` | `/api/admin/b2b/dunning` | `?status` | `DunningRun[]` |
| `POST` | `/api/admin/b2b/dunning/:id/advance` | `{ idempotencyKey }` | `DunningStep` |
| `POST` | `/api/admin/b2b/dunning/:id/export` | `{ adapter: "lindorff"|"visma" }` | `{ externalRef }` |
| `GET` | `/api/admin/b2b/currency/rates` | `?from&to&date` | `CurrencyRate[]` |
| `POST` | `/api/admin/b2b/currency/sync` | — (manuell trigger) | `{ inserted }` |

### Public / storefront

| Metode | Path | Beskrivelse |
|---|---|---|
| `POST` | `/api/storefront/v1/b2b/rfq` | Kunde sender RFQ (krever `Idempotency-Key`) |
| `GET` | `/api/storefront/v1/b2b/quotes/:token` | Hent tilbud via signert token (markerer `viewed_at`) |
| `POST` | `/api/storefront/v1/b2b/quotes/:token/accept` | Aksepter tilbud → returnerer `orderId` |
| `POST` | `/api/storefront/v1/b2b/quotes/:token/reject` | Avvis tilbud |
| `GET` | `/api/storefront/v1/b2b/portal/account` | Bedriftskonto-summary (krever pålogget B2B-bruker) |
| `GET` | `/api/storefront/v1/b2b/portal/orders` | Felles ordre-historikk |
| `GET` | `/api/storefront/v1/b2b/portal/approvals` | Pending-godkjenninger for innlogget innkjøper |
| `POST` | `/api/storefront/v1/b2b/portal/cart/items` | Legg til i delt handlevogn |
| `POST` | `/api/storefront/v1/b2b/portal/checkout/invoice` | Faktura-checkout (mode='b2b_invoice') |

Feature-disabled svar: `404 { error: "feature_disabled", feature: "b2b", front: "<slug>" }` matcher storefront-v1-kontrakten.

## UI-overflater

Alle scopet i `.admin-nerve-scope`, i18n via `useTranslation()`.

| Route | Komponent | Skjermbilde |
|---|---|---|
| `/admin/salg/b2b/bedrifter` | `b2b/Bedriftskontoer.tsx` | Tabell over alle kontoer (status, kreditt-grense, utestående, neste forfall). Filter på status/segment. |
| `/admin/salg/b2b/bedrifter/:id` | `b2b/BedriftskontoDetalj.tsx` | Tabs: Oversikt, Innkjøpere (`AccountUsersTable`), Kreditt (`CreditPanel`), Prisliste-tilknytning, Ordrer, Tilbud, Forfall. |
| `/admin/salg/b2b/godkjenninger` | `b2b/Godkjenninger.tsx` | Pending-kø, en-klikks godkjenn/avvis med kommentar-modal. |
| `/admin/salg/b2b/rfq` | `b2b/RfqInnboks.tsx` | Innboks (new/assigned/quoted), tildel selger, åpne i bygger. |
| `/admin/salg/b2b/tilbud` | `b2b/Tilbud.tsx` | Liste (draft/sent/viewed/accepted/expired), konverterings-rate-stripe. |
| `/admin/salg/b2b/tilbud/:id` | `b2b/TilbudsBygger.tsx` | Linje-editor (`QuoteLineEditor`) med live margin-snapshot fra Profit Engine, valuta-velger, gyldighet, "Send"-knapp som genererer PDF + e-post. |
| `/admin/salg/b2b/prislister` | `b2b/Prislister.tsx` | Unified pris-listene filtrert på `channel='b2b'`. CSV-import-modal. Diff-tidslinje fra `unified_price_list_audit`. |
| `/admin/salg/b2b/kontrakter` | `b2b/KontraktsPriser.tsx` | Liste over `contract_pricing_agreements` med trapp-visualisering, fremdrifts-bar mot commit-volum, varsel når trinn nås. |
| `/admin/salg/b2b/forfall` | `b2b/Forfall.tsx` | Kø av aktive `dunning_runs` med tidslinje (`DunningTimeline`), neste step + "Send nå"-knapp, eksporter til inkasso-modal. |
| `/admin/innstillinger/valuta` | `b2b/ValutaInnstillinger.tsx` | Tabell over `currency_rates` (siste 30 dager), manuell sync-knapp, status fra Norges Bank. |

Kunde-portal (i `artifacts/storefront-template/src/pages/min-side/`):

- `/min-side/bedrift` — kontoinfo, byttekonto-velger
- `/min-side/bedrift/godkjenninger` — pending for meg
- `/min-side/bedrift/ordrer` — felles historikk
- `/min-side/bedrift/tilbud` — sendte/aksepterte
- `/min-side/bedrift/handlevogn` — felles handlevogn

## Avhengigheter

**Kryss-kategori:**
- **A. BaaS** — public B2B-API ligger under `/api/storefront/v1/b2b/*` (bruker samme front-resolver-mønster som resten av storefront-v1).
- **C. PIM** — produkter/varianter må ha rene SKU-er og priser; CSV-import for prislister forutsetter PIM-master.
- **H. CDP** — `pricing_segment_keys` på `business_accounts` mappes mot CDP-segmenter for auto-tildeling.
- **Profit Engine fase 1–3** — quote-bygger og kontrakt-trapper bruker `cogs_ore_snapshot` + `marginPctSnapshot`.
- **Tripletex (#2376)** — faktura-checkout pusher bilag via `accounting_sync_log`.

**Tekniske eksterne (ingen npm-installasjoner i denne planen):**
- Norges Bank rate-API (offentlig, ingen auth) — daglig sync i `currency-sync.ts`.
- Bisnode / Experian / Lindorff (allerede levert via #2377-adapter).
- Lindorff/Visma inkasso (CSV/SFTP MVP, kontraktsignering kreves).
- Resend (e-post), Puppeteer (PDF — allerede installert), Postgres LISTEN/NOTIFY (`SharedCache` for invalidering av prislister).

## Sprint 0

Første konkrete tasks før hovedimplementering. Hver 1–3 dager.

### S0-1 — Drizzle-skjemaer for B2B-utvidelse (1 d)

**Beskrivelse:** Legg `business_accounts`, `business_users`, `purchase_approvals`, `rfq_requests`, `rfq_lines`, `quotes`, `quote_lines`, `currency_rates`, `dunning_runs`, `dunning_steps`, `unified_price_list_audit` i `shared/schema/`. Sørg for at alle har `tenant_id` + indexer. Verifiser destruktiv-drift-guard.

**Akseptanse:**
- Alle tabeller eksisterer i `shared/schema/b2b-*.ts` og er re-eksportert via `shared/schema/index.ts`.
- `npm run db:push -- --force` kjører rent uten `ALLOW_DESTRUCTIVE_DB_PUSH`.
- TypeScript-typer (`BusinessAccount`, `Quote`, ...) er eksportert.
- Insert-schemas (`createInsertSchema`) eksistererer for alle tabellene.

**Filer:** `shared/schema/b2b-accounts.ts`, `shared/schema/b2b-rfq.ts`, `shared/schema/b2b-currency.ts`, `shared/schema/b2b-dunning.ts`, `shared/schema/unified-pricing.ts`, `shared/schema/index.ts`.

### S0-2 — Norges Bank currency-adapter + daglig sync-jobb (2 d)

**Beskrivelse:** Implementer `CurrencyRateAdapter` (norges-bank), `syncDailyRates`, og scheduler-hook. Fail-closed på network-feil (logg + skip, ikke krasj).

**Akseptanse:**
- `syncDailyRates()` henter EUR/USD/GBP/SEK/DKK rates idempotent på `(rate_date, base, quote)`.
- Cron-schedule kjører 06:00 UTC via `server/scheduler/currency-jobs.ts`.
- `convertOre({amountOre, from, to})` bruker siste rate, kaster `MissingRateError` hvis ingen.
- Manuelt trigger-endepunkt `POST /api/admin/b2b/currency/sync` virker.
- SSRF-vern aktivert (offentlig domene tillatt, redirects fulgt 1 hopp).

**Filer:** `server/services/currency/norges-bank-adapter.ts`, `server/services/currency/currency-sync.ts`, `server/scheduler/currency-jobs.ts`, `server/routes/admin-b2b-pricing.ts`.

### S0-3 — Business-accounts CRUD + admin-UI-skall (3 d)

**Beskrivelse:** `createBusinessAccount`, `inviteBusinessUser` + `/admin/salg/b2b/bedrifter`-side med tabell + opprette-modal.

**Akseptanse:**
- Admin med rolle `tenant_owner`/`org_admin` kan opprette + redigere.
- Liste-endepunktet respekterer `req.tenantContext.tenantId`-filter.
- UI bruker `useTranslation()`, ingen hardkodet engelsk.
- Audit-logg ved opprettelse/oppdatering (`audit_logs` med `action='b2b_account_*'`).

**Filer:** `server/services/b2b/business-accounts.ts`, `server/routes/admin-b2b-accounts.ts`, `client/src/pages/admin/_shell/b2b/Bedriftskontoer.tsx`, `client/src/pages/admin/_shell/b2b/BedriftskontoDetalj.tsx`.

### S0-4 — Purchase-approvals-engine + scheduler (2 d)

**Beskrivelse:** `evaluateApprovalRequirement` koblet inn i checkout-pipeline. `approval-expire-jobs.ts` markerer `pending` → `expired` etter 24t.

**Akseptanse:**
- Ordre fra `purchaser` over `can_approve_above_ore` får status `awaiting_approval`.
- `account_admin`-bruker kan godkjenne/avvise i admin + portal.
- Lagerreservasjon holdes mens pending; frigis ved expire/reject.
- TTL-jobb kjører hvert 15. minutt og er idempotent.

**Filer:** `server/services/b2b/purchase-approvals.ts`, `server/scheduler/approval-expire-jobs.ts`, `server/checkout/checkout-pipeline.ts` (hook).

### S0-5 — RFQ-mottak (public + admin innboks) (2 d)

**Beskrivelse:** `submitRfq` + storefront-endepunkt + admin-innboks-side. Ingen quote-generering ennå.

**Akseptanse:**
- `POST /api/storefront/v1/b2b/rfq` validerer Zod, deduper på `Idempotency-Key`.
- E-post-varsel til selger via Resend.
- `RfqInnboks.tsx` viser nye RFQer + tildel-knapp.
- Aksepterer RFQ uten innlogget B2B-bruker (lagrer kontaktopplysninger).

**Filer:** `server/services/b2b/rfq-service.ts`, `server/routes/admin-b2b-rfq.ts`, `server/api-public/routes/storefront-b2b-rfq.ts`, `client/src/pages/admin/_shell/b2b/RfqInnboks.tsx`.

### S0-6 — Idempotens-log for B2B-mutasjoner (1 d)

**Beskrivelse:** `b2b_idempotency_log`-tabell + helper `withIdempotency(key, kind, fn)`. Mønster fra `accounting_sync_log`.

**Akseptanse:**
- UNIQUE-indeks på `(tenant_id, kind, idempotency_key)`.
- Helper returnerer cached resultat ved retry.
- Brukes fra `sendQuote`, `materializeQuoteAsPriceList`, `advanceDunningStep`.

**Filer:** `shared/schema/b2b-idempotency.ts`, `server/services/b2b/idempotency.ts`.

### S0-7 — Unified pricing UI for B2B-preset (2 d)

**Beskrivelse:** `Prislister.tsx` filtrert på `channel='b2b'`, opprette-form med valuta-velger og volum-trapp-editor.

**Akseptanse:**
- Admin kan opprette `unified_price_lists` med EUR/USD currency.
- Volum-trapp-editor lagrer flere `unified_price_list_items` med samme `product_id` + ulike `min_quantity`.
- Resolver-pre-test-knapp viser hvilken pris en valgt kunde + qty får.
- Audit-rad i `unified_price_list_audit` ved hver lagring.

**Filer:** `client/src/pages/admin/_shell/b2b/Prislister.tsx`, `client/src/components/admin/b2b/PricingTierEditor.tsx`, `server/routes/admin-b2b-pricing.ts`.

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Sprint 0 (S0-1 → S0-7) ferdig: skjema, accounts CRUD, RFQ-mottak, currency-sync, B2B-prisliste-UI. | 2.5 uker |
| **MVP-2** | Felles handlevogn, kjøps-godkjenning ende-til-ende (admin + kunde-portal), Profit-Engine-margin-badge i admin. | 2 uker |
| **V1** | B2B-faktura-checkout (`mode='b2b_invoice'`) + `evaluateCreditForOrder`-hook + Tripletex-bilag-push. Multi-currency i checkout-display. | 2.5 uker |
| **V1.1** | Tilbuds-bygger med PDF-render + signert kunde-aksept-lenke + auto-konvertering til ordre + materializering som `legacy_source='rfq'`-prisliste. | 3 uker |
| **V2** | Kontrakts-priser med volum-tracker, tier-cross-events, year-end credit note, fornyelse-anbefaling. | 2.5 uker |
| **V2.1** | Forfalls-pipeline (4 steg + gebyr) + Lindorff/Visma-eksport-adapter. | 2 uker |
| **V3** | Cross-org wholesale-priser (selger-org → kjøper-org via `cross_org_wholesale_agreements`), B2B-segmenter fra CDP. | 2 uker |

## Risiko + åpne valg

1. **Kreditt-blokk vs. salg** — for streng `evaluateCreditForOrder` blokkerer legitime ordre. **Tiltak:** "soft-warn" mode (admin notifiseres, ordre går igjennom) styrt av `business_accounts.credit_enforcement` (soft/hard), default soft i MVP, hard fra V1.
2. **Multi-currency drift** — Norges Bank publiserer ikke i helger / fri-dager. **Tiltak:** `convertOre` faller tilbake til siste tilgjengelige rate ≤7 dager gammel; eldre = `MissingRateError` + alarm. Admin kan låse manuell rate via `currency_rate_overrides` (V2).
3. **Tilbuds-PDF-design** — egen mal eller arve faktura-template? **Valg:** egen B2B-tilbud-template med tenant-branding via Puppeteer (Ditt Produkt og Ditt Selskap får ulik header). Fallback til faktura-template hvis tenant ikke har egen.
4. **Inkasso-eksport-format** — Lindorff/Visma har ulike fil-formater. **Tiltak:** pluggbar `CollectionAgencyAdapter`-pattern (samme stil som credit-providers). MVP = CSV med dokumenterte kolonner; SFTP/REST i V3.
5. **RFQ → prisliste-eksplosjon** — hvis hver akseptert RFQ blir egen `unified_price_list`-rad, kan tabellen bli stor. **Tiltak:** auto-arkivering etter 12 mnd uten bruk (status=`archived`, `active=false`); resolver ignorerer arkiverte. Cleanup-jobb månedlig.
6. **Konkurrerende B2B-prisrammer** — kunde har både segment-prisliste og kunde-spesifikk + RFQ-prisliste. **Tiltak:** resolveren prioriterer allerede via `priority` ASC; UI viser eksplisitt "Hvilken pris vinner?" preview-verktøy så admin kan validere før utsending.
7. **Felles handlevogn-konflikt** — to innkjøpere endrer samtidig. **Tiltak:** optimistisk lås på `business_account_carts.version`; klient får 409 + auto-refresh-strategi.
8. **Org-bleed via wholesale** — cross-org-priser kunne lekkes hvis assignment ikke setter `organizationId`. **Tiltak:** resolveren er allerede FAIL-CLOSED på org-scope (verifisert i `price-resolver.ts`); UI håndhever obligatorisk org-velger ved opprettelse av `wholesale_cross_org`-lister.
9. **Kreditt-provider-kostnad i prod** — Bisnode tar betalt pr. oppslag. **Tiltak:** cache 30d default + admin må eksplisitt klikke "Tving ny sjekk" (med advarsel om kostnad).

## Performance / skaleringsbudsjett

Mål-tall pr. tenant med 1 000 bedriftskontoer + 50 000 ordrer/år.

| Operasjon | P50 | P95 | Throughput-mål |
|---|---|---|---|
| `resolveUnifiedPrice` (cache-warm) | 8 ms | 30 ms | 2 000 rps pr. node |
| `resolveUnifiedPrice` (cache-cold, B2B m/contract) | 25 ms | 80 ms | 500 rps |
| `evaluateCreditForOrder` (cache-treff) | 12 ms | 40 ms | 500 rps |
| `submitRfq` | 60 ms | 200 ms | 50 rps |
| `sendQuote` (PDF + e-post) | 1.8 s | 4 s | 5 rps (kø-basert) |
| `convertQuoteToOrder` | 150 ms | 500 ms | 20 rps |
| `syncDailyRates` (15 valutapar) | 2 s | 6 s | 1× / dag |
| `advanceDunningStep` | 200 ms | 700 ms | batch 100/min |
| Admin liste-endepunkter (paginering 50) | 60 ms | 250 ms | 200 rps |

**Lagrings-vekst-prognose** (per tenant, per år):

| Tabell | Rader/år | Bytes/rad ca. | Total/år |
|---|---|---|---|
| `unified_price_list_audit` | 50 000 | 800 | 40 MB |
| `quotes` + `quote_lines` | 5 000 + 25 000 | 1 200 / 400 | 16 MB |
| `rfq_requests` + `rfq_lines` | 8 000 + 30 000 | 800 / 300 | 15 MB |
| `purchase_approvals` | 12 000 | 600 | 7 MB |
| `currency_rates` (15 par × 365 d) | 5 475 | 200 | 1 MB |
| `dunning_runs` + `dunning_steps` | 2 000 + 6 000 | 400 / 300 | 2.6 MB |
| `credit_checks` | 4 000 | 4 000 | 16 MB |

Totalt ~100 MB/tenant/år for B2B-vertikalen — innenfor budsjett selv ved 100+ tenants. Indeks-overhead estimeres til 30–40 % på toppen.

**Cache-strategi:** `unified_price_lists` + `_items` invalideres via `SharedCache` (`postgres-notify`-transport i prod) ved enhver mutasjon. `currency_rates` caches 1 t i prosess-minne (oppdateres uansett bare 1× / dag). `business_accounts` caches per `tenantId` 5 min med eksplisitt invalidering ved endring.
