# F. Membership + paid community

## Status pr. mai 2026

Ikke startet. Datamodellen ligger i `shared/schema/membership.ts` (Task #2299) — tabeller er pushet, men det finnes ingen routes, services, scheduler-jobber eller admin-UI ennå. Tier-binding mot eksisterende `subscriptions`-pipeline er ikke koblet, `articles.required_membership_tier_id` finnes ikke som kolonne, og det er ingen Discourse SSO eller donor-XML. Sprint 0 nedenfor er første reelle leveranse.

## Mål + verdi

Åpner virksomheter hvor produktet er **tilgang** istedenfor en fysisk vare: paywall-aviser, content creators, bransjeforeninger, online-skoler, fitness-apper, fanklubber og non-profit donor-programmer. Vi gjenbruker abo-pipelinen vi allerede har (Stripe Subscriptions + Vipps Recurring + `subscriptions`-tabellen) og legger på fire nye lag: tier-katalog, entitlement-resolver, innholds-gating på Article Hub og en donor-modul med norsk skattefradrag-rapportering. En tenant skal kunne slå på `membership_enabled` og ha en betalende paywall i prod på under en dag.

## Funksjoner

### F1. Medlemskaps-tier (gratis / basic / premium / VIP)

- Tier-katalog pr `(tenant_id, brand_id, front_id)` med navn, slug, pris i ØRE, valuta, fakturerings-intervall (`month` | `year` | `lifetime`), trial-dager og sortering. Sortering definerer hierarki: lavere `sort_order` = lavere tier — entitlement-resolver bruker dette til "har minimum tier"-sjekk.
- Pluggbare features pr tier (`tier_features.feature_key/value`). Rene boolske (`downloads=true`), tellende (`max_seats=5`) eller fritt-format (`forum_categories=premium,vip`).
- Trial: `trialDays > 0` setter `memberships.trial_ends_at` ved opprettelse; status `trialing` til trial slutter, så `active`. Stripe trial brukes som primær PSP-trial (vi setter `trial_period_days` på Subscription); Vipps har ingen native trial — vi setter periode-start til `now + trialDays` og holder lokalt.
- Pause / skip / swap gjenbruker `subscription-engine` (`server/services/subscriptions/`): `memberships.subscription_id` peker på samme rad som fysisk-abo, men `metadata.kind = 'membership'` og `metadata.tier_id` snapshottes.
- Pro-rata ved tier-bytte: `proratedAmountOre` regnes som `(nyTier - gammelTier) * (gjenstående dager / periode)` i øre, rundet til nærmeste hele øre. Stripe håndterer dette native (`proration_behavior: 'create_prorations'`); Vipps krever manuell engangs-ordre på diff-beløpet.
- Cancellation: `cancel_at_period_end=true` lar kunden bruke ut perioden, `cancelled_at` settes umiddelbart men status er `active` til `currentPeriodEnd`, så `expired`.

### F2. Innholds-gating (Article Hub + video + downloads)

- **Primær gating-mekanisme:** ny kolonne `articles.required_membership_tier_id` (FK til `membership_tiers.id`). Article Hub (`/admin/innhold/artikler`) får tier-velger. Storefront SDK kaller ny `GET /api/storefront/v1/articles/:slug` som returnerer enten full body eller paywall-payload.
- **Sekundær mekanisme:** `membership_content_items` for video / kurs / downloads (innhold som ikke ligger i `articles`-tabellen). Samme gating-API.
- Smooth paywall: `smoothPaywallPct` (0–100) styrer hvor mye av body som rendres før paywall-kuttet. Server-side splitter — aldri bare CSS-skjul (lekkasje-risiko).
- Tids-sperre: `publishedAt` + `metadata.tier_unlock_offsets = { basic: 86400, free: 604800 }` (sekunder etter `publishedAt` før hver tier får tilgang). Premium ser med en gang, basic dagen etter, free etter en uke.
- Geo-fence: `geoAllowList` / `geoBlockList` (ISO-2). Bruker eksisterende `geoip-lite` + `req.headers['cf-ipcountry']` (Cloudflare-header er autoritativ når satt).
- Server-side enforcement: hver `GET /api/storefront/v1/articles/:slug` kjører gating FØR rendering. Klient-side toggle alene er ALDRI tilstrekkelig.
- Cache-invalidering: paywall-svar caches i `SharedCache` med key `paywall:{frontId}:{contentId}:{tierId|anon}`. Ved tier-endring eller article-republisering: `invalidateMembershipCache(tenantId, contentId?)` via `CACHE_TRANSPORT=postgres-notify`.

### F3. Forum / community

- **Primær: Discourse SSO.** Discourse kjører på tenant-spesifikt subdomene (`forum.<tenant>.com`). MatrixCORE er SSO-provider (`/api/community/discourse/sso`). Tier → Discourse-gruppe synkes ved login og webhook fra `memberships`-status-endring. Implementeres via `discourse-bridge.ts` adapter.
- **Sekundær fallback: lett egen tråde-modell** (`forum_categories` / `forum_threads` / `forum_posts` / `forum_likes` i ny `shared/schema/forum.ts`). Brukes når tenant ikke vil sette opp Discourse, eller for små communities. Read-write API på `/api/storefront/v1/forum/*`. Ingen real-time — TanStack Query polling og `last_post_at` er nok i V2.
- **Discord-bro:** `discord-bridge.ts` adapter tildeler/fjerner roller via Discord Bot API. Trigget av `membership_lifecycle`-event (status-endring, tier-bytte). Idempotent: holder snapshot av tildelte roller i `community_links.assigned_roles`.
- **Slack-bro:** lavt-prioritet, kommer i V2.1 sammen med Discord.
- Moderasjon: rapporterte poster / bans håndteres i admin-UI (`/admin/community/moderasjon`). Flagget innhold + status-endringer logges i `audit_logs`.

### F4. Donor-management (non-profit)

- Engangs- / månedlig / årlig donasjon via samme PSP-er som ordinær checkout (Stripe Charge for engangs, Stripe Subscription / Vipps Agreement for periodisk).
- Anonymitet: `public` (navn + beløp på tavle), `name_only` (kun navn), `anonymous` (skjult). Donor-tavlen filtrerer på dette feltet.
- Fundraising-kampanjer (`donation_campaigns`) med `goal_ore`, `raised_ore`, framdrifts-bar i storefront-blokk. `raisedOre` oppdateres atomisk via raw SQL i samme transaksjon som donation-confirm.
- Faddere/sponsoring: implementeres som månedlig donasjon med `metadata.sponsorship_program_id` for rapportering.
- **Skattefradrag-rapportering Norge:** Skatteetaten krever XML-innrapportering pr `gavemottaker` for organisasjoner registrert i Frivillighetsregisteret som har godkjent gavemottaker-status (skatteloven § 6-50). Beløp 500–25 000 kr pr donor pr år gir fradrag. Vi kjører årlig batch-jobb i januar som:
  1. Aggregerer alle `donations.status='confirmed'` for forrige kalenderår, gruppert pr `customer_id`.
  2. Filtrerer på `tax_deductible=true`, ekskluderer anonyme.
  3. Krever fødselsnummer (lagret som SHA-256 hash + krypterte siste 5 sifre i `metadata`, dekrypteres bare ved generering).
  4. Genererer XML i Skatteetatens 3rd-party-rapport-format ("Gaver til frivillige organisasjoner", versjon 2.0+) og PDF-kvittering pr donor.
  5. Markerer `tax_receipts.status='reported'` og lagrer XML-batch-id i `metadata.altinn_reference`.
- Innsendelse til Altinn skjer manuelt fra admin-UI i V3 (vi genererer XML, admin laster opp). Direkte Altinn API-integrasjon er V3.1.

### F5. Innholds-bibliotek + progresjon + sertifikater

- Kurs-hierarki via `membership_content_items.metadata.parent_id` + `sort_order` (kurs → modul → leksjon). Vi kunne ha egen tabell, men jsonb holder for V1.
- Progresjon: `membership_content_progress` (UNIQUE pr `customer_id, content_id`). Klient sender `POST /api/storefront/v1/content/:id/progress` med `unitsCompleted`, server beregner `progressPct = round(unitsCompleted / totalUnits * 100)`.
- Sertifikat: `issuesCertificate=true` + `progressPct >= certificationThresholdPct` trigger PDF-generering (`@react-pdf/renderer`) med `recipientName` snapshot, lagring i object-storage, `pdfUrl` på `membership_content_certificates`.
- Quizer: V3, ikke i scope V1/V2.

### F6. Live-events for medlemmer

- Gjenbruker `E. Booking` (egen plan). Tier-eksklusiv tilgang via `bookings.required_membership_tier_id` (samme mønster som artikler).
- Recordings: opplastes som `membership_content_items.type='video'` etter event-slutt. Tier-gating likt resten.

## Datamodell

Eksisterende tabeller (i `shared/schema/membership.ts`, Task #2299) brukes uendret. Nye tabeller / kolonner som må legges til i denne kategorien:

```ts
// shared/schema/membership.ts — UTVIDELSE
// Idempotency-tabell for muterende membership-operasjoner mot PSP
// (Stripe Subscription create/update, Vipps agreement create).
// Mønster fra accounting_sync_log (Task #2376).
export const membershipPspSyncLog = pgTable("membership_psp_sync_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  membershipId: varchar("membership_id").notNull().references(() => memberships.id, { onDelete: "cascade" }),
  // 'create_subscription' | 'update_subscription' | 'cancel_subscription' | 'change_tier'
  kind: text("kind").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  provider: text("provider").notNull(), // 'stripe' | 'vipps' | 'manual'
  providerRef: text("provider_ref"),
  status: text("status").notNull().default("pending"), // 'pending' | 'success' | 'failed'
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (t) => [
  uniqueIndex("membership_psp_sync_log_key_unq").on(t.tenantId, t.membershipId, t.kind, t.idempotencyKey),
  index("membership_psp_sync_log_membership_idx").on(t.membershipId),
  index("membership_psp_sync_log_status_idx").on(t.status),
]);

// Lifecycle-event-log brukt av community-bridges (Discord/Discourse/Slack)
// + audit. Append-only.
export const membershipLifecycleEvents = pgTable("membership_lifecycle_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  membershipId: varchar("membership_id").notNull().references(() => memberships.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id").notNull(),
  // 'created' | 'tier_changed' | 'paused' | 'resumed' | 'cancelled' | 'expired' | 'reactivated'
  eventType: text("event_type").notNull(),
  fromTierId: varchar("from_tier_id"),
  toTierId: varchar("to_tier_id"),
  payload: jsonb("payload").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // Bridge-status: per provider hvor langt synkroniseringen har kommet.
  // {"discord": "synced", "discourse": "pending"}
  bridgeStatus: jsonb("bridge_status").default(sql`'{}'::jsonb`),
}, (t) => [
  index("membership_lifecycle_events_tenant_idx").on(t.tenantId),
  index("membership_lifecycle_events_membership_idx").on(t.membershipId),
  index("membership_lifecycle_events_created_idx").on(t.createdAt.desc()),
]);

// Forum (lett fallback når Discourse ikke brukes).
// shared/schema/forum.ts
export const forumCategories = pgTable("forum_categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  brandId: varchar("brand_id"),
  frontId: varchar("front_id"),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  minTierId: varchar("min_tier_id").references(() => membershipTiers.id, { onDelete: "set null" }),
  sortOrder: integer("sort_order").notNull().default(0),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("forum_categories_tenant_slug_unq").on(t.tenantId, t.slug),
  index("forum_categories_tenant_idx").on(t.tenantId),
]);

export const forumThreads = pgTable("forum_threads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  categoryId: varchar("category_id").notNull().references(() => forumCategories.id, { onDelete: "cascade" }),
  authorCustomerId: varchar("author_customer_id").notNull(),
  title: text("title").notNull(),
  slug: text("slug").notNull(),
  status: text("status").notNull().default("open"), // 'open' | 'locked' | 'archived' | 'reported'
  pinnedAt: timestamp("pinned_at"),
  postCount: integer("post_count").notNull().default(0),
  lastPostAt: timestamp("last_post_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("forum_threads_category_slug_unq").on(t.categoryId, t.slug),
  index("forum_threads_tenant_idx").on(t.tenantId),
  index("forum_threads_category_lastpost_idx").on(t.categoryId, t.lastPostAt.desc()),
]);

export const forumPosts = pgTable("forum_posts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  threadId: varchar("thread_id").notNull().references(() => forumThreads.id, { onDelete: "cascade" }),
  authorCustomerId: varchar("author_customer_id").notNull(),
  parentPostId: varchar("parent_post_id"),
  bodyMd: text("body_md").notNull(),
  bodyHtml: text("body_html").notNull(), // server-rendered, sanitized
  likeCount: integer("like_count").notNull().default(0),
  status: text("status").notNull().default("visible"), // 'visible' | 'hidden' | 'deleted' | 'reported'
  createdAt: timestamp("created_at").defaultNow().notNull(),
  editedAt: timestamp("edited_at"),
}, (t) => [
  index("forum_posts_thread_idx").on(t.threadId, t.createdAt),
  index("forum_posts_author_idx").on(t.authorCustomerId),
  index("forum_posts_status_idx").on(t.status),
]);

export const forumPostLikes = pgTable("forum_post_likes", {
  postId: varchar("post_id").notNull().references(() => forumPosts.id, { onDelete: "cascade" }),
  customerId: varchar("customer_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("forum_post_likes_unq").on(t.postId, t.customerId),
]);
```

**Endringer på eksisterende tabeller:**

- `articles`: legg til `required_membership_tier_id varchar references membership_tiers.id on delete set null`, `paywall_visible_pct integer default 100 not null`, `tier_unlock_offsets jsonb default '{}'`. Index `articles_required_tier_idx`.
- `bookings` (kategori E): tilsvarende `required_membership_tier_id`.
- `membership_tiers`: bytt `tenant_id default 'matrixcore'` til `references(() => tenants.id)` (Task #2294-konsistens) — gjøres som egen migrerings-task, ikke i Sprint 0.

**Multi-tenant:** alle nye tabeller har `tenant_id` med FK til `tenants` og index. `forum_*` har i tillegg `brand_id`/`front_id` for scoping. Ingen RLS — route-laget filtrerer via `req.tenantContext`.

## Kode-arkitektur

```
server/services/membership/
  tiers.ts                  // CRUD + sortering
  entitlements.ts           // resolver: customerId → CustomerEntitlements
  gating.ts                 // article/content gating-decision
  tier-changes.ts           // pro-rata + PSP-sync
  lifecycle.ts              // event-emitter + bridge-dispatch
  paywall-render.ts         // smooth-cut av article body
server/services/membership/psp/
  stripe-subscription-binder.ts
  vipps-agreement-binder.ts
  manual-binder.ts          // gratis tier / admin-opprettet
server/services/community-bridge/
  bridge-adapter.ts         // interface
  discourse-bridge.ts       // SSO + group sync
  discord-bridge.ts         // role sync via bot
  slack-bridge.ts           // V2.1
  forum-internal.ts         // light-weight forum CRUD
server/services/donations/
  donations-engine.ts       // create + confirm
  campaigns.ts              // raised_ore atomic update
  tax-receipts.ts           // årlig batch
  norway-tax-xml.ts         // Skatteetaten-XML-generator
server/scheduler/
  membership-jobs.ts        // fornyelser, expiration, sertifikater, tax-receipt batch
server/routes/
  admin-membership.ts       // /api/admin/membership/*
  admin-community.ts        // /api/admin/community/*
  admin-donations.ts        // /api/admin/donations/*
  storefront-membership.ts  // /api/storefront/v1/memberships/*
  storefront-content-gate.ts// /api/storefront/v1/content/*
  storefront-forum.ts       // /api/storefront/v1/forum/*
  storefront-donations.ts   // /api/storefront/v1/donations/*
  community-discourse-sso.ts// /api/community/discourse/sso

client/src/pages/admin/_shell/medlemskap/
  index.tsx                 // /admin/medlemskap
  tiers.tsx                 // /admin/medlemskap/tier
  medlemmer.tsx             // /admin/medlemskap/medlemmer
  innhold.tsx               // /admin/medlemskap/innhold
client/src/pages/admin/_shell/community/
  index.tsx                 // /admin/community
  moderasjon.tsx            // /admin/community/moderasjon
  bro-status.tsx            // /admin/community/bro
client/src/pages/admin/_shell/donor/
  index.tsx                 // /admin/donor
  kampanjer.tsx             // /admin/donor/kampanjer
  donorer.tsx               // /admin/donor/donorer
  skattefradrag.tsx         // /admin/donor/skattefradrag
client/src/components/admin/medlemskap/
  TierEditor.tsx
  TierFeatureGrid.tsx
  MedlemDetaljDrawer.tsx
  PaywallPreview.tsx

shared/schema/forum.ts      // ny
shared/contracts/storefront-v1.ts   // utvides med membership/content/forum/donations
```

**Kjerne-funksjons-signaturer:**

```ts
// server/services/membership/entitlements.ts
export async function resolveEntitlements(args: {
  tenantId: string;
  customerId: string | null;
  brandId?: string | null;
}): Promise<CustomerEntitlements>;

export function tierMeetsMinimum(
  candidate: { sortOrder: number } | null,
  required: { sortOrder: number } | null,
): boolean;

// server/services/membership/gating.ts
export interface ContentGateInput {
  contentKind: "article" | "membership_content_item" | "booking";
  contentId: string;
  tenantId: string;
  customerId: string | null;
  countryCode: string | null;
}
export async function decideContentAccess(input: ContentGateInput): Promise<PaywallDecision>;
export async function gateAndRenderArticle(slug: string, ctx: ContentGateInput): Promise<{
  decision: PaywallDecision;
  bodyHtml: string | null;
  visibleBodyHtml: string | null;
}>;

// server/services/membership/tier-changes.ts
export async function changeTier(args: {
  membershipId: string;
  toTierId: string;
  reason?: string;
  changedByUserId?: string;
  idempotencyKey: string;
}): Promise<{ tierChange: TierChange; proratedAmountOre: number; pspRef: string | null }>;

// server/services/membership/lifecycle.ts
export async function emitMembershipEvent(args: {
  membershipId: string;
  eventType: "created" | "tier_changed" | "paused" | "resumed" | "cancelled" | "expired" | "reactivated";
  fromTierId?: string | null;
  toTierId?: string | null;
  payload?: Record<string, unknown>;
}): Promise<void>;

// server/services/community-bridge/bridge-adapter.ts
export interface CommunityBridgeAdapter {
  readonly provider: "discord" | "discourse" | "slack";
  syncMembership(args: {
    membership: Membership;
    tier: MembershipTier | null;
    link: CommunityLink | null;
  }): Promise<{ assignedRoles: string[]; status: "linked" | "pending" | "revoked" }>;
  generateInviteUrl(args: { customerId: string; tenantId: string }): Promise<string>;
  handleWebhook(rawBody: Buffer, headers: Record<string, string>): Promise<void>;
}

// server/services/community-bridge/discourse-bridge.ts
export async function generateDiscourseSso(args: {
  tenantId: string;
  customerId: string;
  payload: string; // base64 fra Discourse
  sig: string;
}): Promise<{ redirectUrl: string }>;

// server/services/donations/donations-engine.ts
export async function createDonation(args: {
  tenantId: string;
  campaignId?: string | null;
  customerId?: string | null;
  amountOre: number;
  frequency: "one_time" | "monthly" | "yearly";
  anonymity: "public" | "name_only" | "anonymous";
  donor: { name?: string; email?: string; nationalIdHash?: string };
  idempotencyKey: string;
}): Promise<{ donation: Donation; pspIntent: { provider: string; clientSecret?: string; redirectUrl?: string } }>;

export async function confirmDonation(args: {
  donationId: string;
  providerPaymentRef: string;
}): Promise<Donation>;

// server/services/donations/tax-receipts.ts
export async function generateTaxReceiptsForYear(args: {
  tenantId: string;
  year: number;
  dryRun?: boolean;
}): Promise<{ generated: number; skipped: number; errors: number }>;

// server/services/donations/norway-tax-xml.ts
export async function buildSkatteetatenXml(args: {
  tenantId: string;
  year: number;
  receiptIds: string[];
}): Promise<{ xml: string; batchReference: string; receiptCount: number }>;
```

## API-endepunkter

| Metode | Path | Scope | Request | Response |
|---|---|---|---|---|
| GET | `/api/admin/membership/tiers` | admin | `?status=active` | `{ tiers: MembershipTier[] }` |
| POST | `/api/admin/membership/tiers` | admin | `InsertMembershipTier` | `{ tier: MembershipTier }` |
| PATCH | `/api/admin/membership/tiers/:id` | admin | `Partial<InsertMembershipTier>` | `{ tier }` |
| POST | `/api/admin/membership/tiers/:id/features` | admin | `{ featureKey, value }` | `{ feature: TierFeature }` |
| GET | `/api/admin/membership/members` | admin | `?tierId=&status=&q=` | `{ members: MembershipWithCustomer[], total }` |
| POST | `/api/admin/membership/members/:id/change-tier` | admin | `{ toTierId, reason }` (Idempotency-Key) | `{ membership, tierChange, proratedAmountOre }` |
| POST | `/api/admin/membership/members/:id/cancel` | admin | `{ atPeriodEnd: boolean, reason? }` | `{ membership }` |
| POST | `/api/admin/membership/members/:id/pause` | admin | `{ pausedUntil: ISO }` | `{ membership }` |
| GET | `/api/admin/community/forum/reported` | admin | — | `{ posts: ForumPost[], threads: ForumThread[] }` |
| POST | `/api/admin/community/forum/posts/:id/moderate` | admin | `{ action: 'hide'\|'delete'\|'restore' }` | `{ post }` |
| GET | `/api/admin/community/bridges` | admin | — | `{ bridges: { provider, status, linkedCount }[] }` |
| GET | `/api/admin/donations/campaigns` | admin | — | `{ campaigns: DonationCampaign[] }` |
| POST | `/api/admin/donations/campaigns` | admin | `InsertDonationCampaign` | `{ campaign }` |
| GET | `/api/admin/donations/donors` | admin | `?year=&campaignId=` | `{ donors: DonorAggregate[] }` |
| POST | `/api/admin/donations/tax-receipts/run` | admin | `{ year, dryRun? }` | `{ generated, skipped, errors, jobId }` |
| GET | `/api/admin/donations/tax-receipts/:year/xml` | admin | — | `application/xml` (Skatteetaten-format) |
| GET | `/api/storefront/v1/memberships/tiers` | public (per front) | — | `{ tiers: PublicTier[] }` |
| POST | `/api/storefront/v1/memberships` | session | `{ tierId, paymentMethod }` (Idempotency-Key) | `{ membershipId, status, clientSecret? }` |
| POST | `/api/storefront/v1/memberships/:id/change-tier` | session | `{ toTierId }` (Idempotency-Key) | `{ membership, proratedAmountOre }` |
| POST | `/api/storefront/v1/memberships/:id/cancel` | session | `{ atPeriodEnd: boolean }` | `{ membership }` |
| GET | `/api/storefront/v1/me/entitlements` | session | — | `CustomerEntitlements` |
| GET | `/api/storefront/v1/articles/:slug` | public | — | `{ article, paywall: PaywallDecision, bodyHtml, visibleBodyHtml }` |
| GET | `/api/storefront/v1/content/:slug` | public | — | `{ item, paywall, bodyHtml, visibleBodyHtml }` |
| POST | `/api/storefront/v1/content/:id/progress` | session | `{ unitsCompleted }` | `{ progressPct, completedAt? }` |
| GET | `/api/storefront/v1/content/:id/certificate` | session | — | `application/pdf` |
| GET | `/api/storefront/v1/forum/categories` | public | — | `{ categories: ForumCategory[] }` |
| GET | `/api/storefront/v1/forum/categories/:slug/threads` | public | `?cursor=` | `{ threads, nextCursor }` |
| POST | `/api/storefront/v1/forum/threads` | session | `{ categoryId, title, bodyMd }` (Idempotency-Key) | `{ thread, firstPost }` |
| POST | `/api/storefront/v1/forum/threads/:id/posts` | session | `{ bodyMd, parentPostId? }` (Idempotency-Key) | `{ post }` |
| POST | `/api/storefront/v1/forum/posts/:id/like` | session | — | `{ likeCount }` |
| POST | `/api/storefront/v1/forum/posts/:id/report` | session | `{ reason }` | `204` |
| GET | `/api/storefront/v1/donations/campaigns` | public | — | `{ campaigns }` |
| POST | `/api/storefront/v1/donations` | public | `{ campaignId?, amountOre, frequency, anonymity, donor }` (Idempotency-Key) | `{ donationId, pspIntent }` |
| GET | `/api/storefront/v1/donations/me/tax-receipts/:year` | session | — | `{ receipt: TaxReceipt, pdfUrl }` |
| GET\|POST | `/api/community/discourse/sso` | session | Discourse SSO-payload | `302 redirect` |
| POST | `/api/webhooks/discord/:tenantId` | webhook | Discord-event (HMAC) | `204` |

Alle muterende endepunkter krever `Idempotency-Key` header og dedupliserer på `(tenantId, key)` via `membership_psp_sync_log` (PSP-kall) eller en mer generell `request_idempotency`-tabell.

## UI-overflater

- `/admin/medlemskap` — oversikts-dashboard. Kort: aktive medlemmer pr tier, MRR pr tier (formatert med `formatCurrency`), churn siste 30 d, trial-konvertering. Komponent: `client/src/pages/admin/_shell/medlemskap/index.tsx`.
- `/admin/medlemskap/tier` — tier-konfigurator. Tabell + drawer (`TierEditor.tsx`, `TierFeatureGrid.tsx`). Pris i kr (input), lagres som ØRE. PSP-binding-felt (Stripe Price ID, Vipps agreement template).
- `/admin/medlemskap/medlemmer` — liste med filter (tier, status, churn-risk fra eksisterende RFM). Klikk åpner `MedlemDetaljDrawer.tsx` med tier-bytte, refusjon, pause, kommunikasjons-historikk.
- `/admin/medlemskap/innhold` — gated-innhold-liste på tvers av artikler + `membership_content_items`. Bulk-tier-tildeling. Smooth-paywall-preview (`PaywallPreview.tsx`).
- `/admin/innhold/artikler` (utvides) — Article Hub får tier-velger i sidepanel + `paywall_visible_pct`-slider + tids-sperre-matrise.
- `/admin/community` — bro-status-dashboard (Discourse / Discord / Slack: tilkoblet, antall synket, siste sync).
- `/admin/community/moderasjon` — rapporterte poster/tråder, ban-liste.
- `/admin/community/bro` — Discourse SSO-config (URL, secret), Discord bot-token, rolle-mapping pr tier.
- `/admin/donor` — kampanje-oversikt med framdrifts-bar.
- `/admin/donor/kampanjer` — CRUD + storefront-blokk-preview.
- `/admin/donor/donorer` — donor-aggregater pr år, top-givere, anonymitets-fordeling.
- `/admin/donor/skattefradrag` — årlig batch-knapp (kjør for år X), liste over genererte kvitteringer, last ned XML, marker som rapportert til Altinn.

Alle admin-sider scopet i `.admin-nerve-scope`, hverdagsnorsk i ledetekst, ingen emojis.

## Avhengigheter

**Kryss-kategori:**
- **A. BaaS** — `/api/storefront/v1/*` membership-endepunkter publiseres via samme kontrakt-pipeline (`shared/contracts/storefront-v1.ts`).
- **C. PIM/DAM** — videoer / kursmateriale lever i DAM (`assets`-tabellen); `membership_content_items.assetId` peker dit.
- **E. Booking** — tier-gating via `bookings.required_membership_tier_id` (samme mønster som artikler).
- **H. CDP** — `membership_lifecycle_events` publiseres som CDP-events (segment-input).
- **Eksisterende:** `subscriptions`-engine, Stripe + Vipps Recurring (PSP-mønster), `articles` + Article Hub, `audit_logs`, `customers`, `geoip-lite`, `SharedCache`/`postgres-notify`, object-storage for PDF-er.

**Tekniske eksterne / npm:**
- `@react-pdf/renderer` — sertifikat- og skattefradrag-PDF.
- `xmlbuilder2` — Skatteetaten-XML-generering.
- Discourse open-source eller Discourse SaaS (forum.example.com).
- Discord Bot API (eksisterende `discord.js` om vi tar inn pakken — alternativt rå REST).
- Mux Video eller Cloudflare Stream for signerte video-URLer (V2; Sprint 0 og MVP bruker rå DAM-asset).

## Sprint 0

**Task F0-1: Article gating-kolonner + storefront-kontrakt-utvidelse (1 dag)**
Beskrivelse: Legg til `required_membership_tier_id`, `paywall_visible_pct`, `tier_unlock_offsets` på `articles`. Utvid `shared/contracts/storefront-v1.ts` med `paywallDecision`-Zod-skjema og utvid `article`-skjema med `paywall`, `visibleBodyHtml`.
Akseptanse:
- Drizzle-skjema-rad oppdatert i `shared/schema/articles.ts`, FK satt med `on delete set null`, index på `required_membership_tier_id`.
- `npm run db:push -- --force` går grønt og passerer destruktiv-drift-guard.
- `paywallDecision`-Zod-typen eksporteres og brukes i nytt `articleWithGating`-respons-skjema.
- Eksisterende article-routes returnerer fortsatt full body når kolonne er NULL (bakoverkompatibel).
Filer: `shared/schema/articles.ts`, `shared/contracts/storefront-v1.ts`.

**Task F0-2: Entitlement-resolver + tier-meets-minimum-helper (2 dager)**
Beskrivelse: Implementer `resolveEntitlements()` i `server/services/membership/entitlements.ts`. Slår opp aktiv `memberships`-rad pr `(tenantId, customerId)`, joiner mot `membership_tiers` + `tier_features`, returnerer `CustomerEntitlements`. `tierMeetsMinimum()` sammenligner `sortOrder`. Cache i `SharedCache` med TTL 60 s pr `(tenantId, customerId)`, invalideres ved `lifecycle.emit`.
Akseptanse:
- Anonyme brukere får `{ tierId: null, tierSlug: 'anonymous', features: {} }`.
- Trial-medlemmer i `trialing`-status får tier-features som `active`.
- `expired` / `cancelled`-status ekskluderes.
- Cache-invalidering trigges ved `emitMembershipEvent`.
Filer: `server/services/membership/entitlements.ts`, `server/services/membership/lifecycle.ts`, `server/cache/shared-cache.ts` (forbruker).

**Task F0-3: Gating-decision + paywall-render-pipeline (2 dager)**
Beskrivelse: `decideContentAccess()` + `gateAndRenderArticle()`. Implementerer geo-fence, tids-sperre, smooth-paywall (server-side body-split etter ord-grense ut fra `paywall_visible_pct`). Ny route `GET /api/storefront/v1/articles/:slug` returnerer `articleWithGating`.
Akseptanse:
- Article med `required_membership_tier_id=premium` returnerer `decision='paywall'` for anonym, `'allow'` for premium-medlem.
- `geoBlockList=['NO']` returnerer `'geo_blocked'` for norsk IP (cf-ipcountry).
- `smoothPaywallPct=50` gir `visibleBodyHtml` = første halvdel av body (avsnitt-grense), aldri midt i en setning.
- Cache-key inkluderer `tierId|anon` så ulike tier får ulike svar.
Filer: `server/services/membership/gating.ts`, `server/services/membership/paywall-render.ts`, `server/routes/storefront-content-gate.ts`.

**Task F0-4: Tier admin-CRUD + medlemmer-liste (2 dager)**
Beskrivelse: `/api/admin/membership/tiers` (GET/POST/PATCH) + `/api/admin/membership/tiers/:id/features` (POST/DELETE) + `/api/admin/membership/members` (GET med filter). Admin-UI: `/admin/medlemskap/tier` og `/admin/medlemskap/medlemmer` med tabell + drawer.
Akseptanse:
- Tenant-scope respekteres (`req.tenantContext.tenantId`).
- Pris-input i kr, lagres som ØRE; tabell viser `formatCurrency(priceOre, currency)`.
- Drag-and-drop sortering av tier oppdaterer `sort_order` atomisk.
- `tier_features`-grid lar admin legge til/fjerne nøkkel-verdier inline.
- Hverdagsnorsk i alle ledetekster, ingen emojis.
Filer: `server/routes/admin-membership.ts`, `client/src/pages/admin/_shell/medlemskap/tier.tsx`, `client/src/pages/admin/_shell/medlemskap/medlemmer.tsx`, `client/src/components/admin/medlemskap/TierEditor.tsx`.

**Task F0-5: PSP-binding via subscription-engine + idempotency-log (3 dager)**
Beskrivelse: `stripe-subscription-binder.ts` + `vipps-agreement-binder.ts` implementerer `createMembershipSubscription()` mot eksisterende abo-engine. Ny tabell `membership_psp_sync_log` (Drizzle), idempotency-key fra `Idempotency-Key`-header. Webhook-router: ved `invoice.paid` / Vipps `CHARGE.CAPTURED` oppdaterer `memberships.currentPeriodEnd` og emitter `lifecycle`-event.
Akseptanse:
- POST `/api/storefront/v1/memberships` med `Idempotency-Key` returnerer samme `membershipId` ved retry.
- Stripe `trial_period_days` settes fra `tiers.trialDays`.
- `membership_psp_sync_log` har UNIQUE på `(tenantId, membershipId, kind, idempotencyKey)`.
- Webhook med invoice.paid avanserer `current_period_end` riktig og emitter `'reactivated'` om status var `past_due`.
- Skjema-objekter ligger i `shared/schema/membership.ts` (destruktiv-drift-guard ok).
Filer: `shared/schema/membership.ts`, `server/services/membership/psp/stripe-subscription-binder.ts`, `server/services/membership/psp/vipps-agreement-binder.ts`, `server/routes/storefront-membership.ts`.

**Task F0-6: Article Hub-integrasjon (tier-velger + preview) (1 dag)**
Beskrivelse: Article-editor i `/admin/innhold/artikler/:id` får sidepanel-seksjon "Medlemstilgang" med tier-dropdown, smooth-paywall-slider og tids-sperre-matrise. `PaywallPreview.tsx`-komponent rendrer hvordan en anonym vs. premium-bruker ser artikkelen.
Akseptanse:
- Tier-dropdown henter fra `/api/admin/membership/tiers` og viser "Åpent" som NULL-valg.
- `paywall_visible_pct`-slider 0–100 med live-tall ("Viser 50% av innhold").
- Lagring kaller PATCH `/api/admin/articles/:id` og invaliderer storefront-cache for slug.
- Preview-knapp åpner modal med rendret HTML pr tier.
Filer: `client/src/pages/admin/_shell/innholds-studio/ArtikkelEditor.tsx`, `client/src/components/admin/medlemskap/PaywallPreview.tsx`, `server/routes/admin-articles.ts` (utvid).

**Task F0-7: Lifecycle-event-tabell + audit-hooks (1 dag)**
Beskrivelse: Ny tabell `membership_lifecycle_events`. `emitMembershipEvent()` skriver event + audit-logs-rad og publiserer på intern event-bus (`paymentEventBus`-mønster) for senere bridge-konsumenter. Bridge-status er tom map i Sprint 0.
Akseptanse:
- Append-only tabell, FK til memberships med cascade.
- Hver tier-bytte / cancel / pause skriver én rad.
- `audit_logs` får tilsvarende rad med `action='membership_lifecycle'`.
- Ingen bridges kalles ennå (V2-arbeid), men event-bus-publisering finnes.
Filer: `shared/schema/membership.ts`, `server/services/membership/lifecycle.ts`.

## Milepæler

| Milepæl | Innhold | Estimat | Leveranse |
|---|---|---|---|
| **MVP** | Sprint 0 (F0-1..F0-7) + Stripe-only PSP-binding + paywall live for én pilot-front | 4 uker | Tenant kan opprette tier, kunde kan abonnere via Stripe, artikler er gated på storefront, admin kan se medlemmer og bytte tier manuelt. |
| **V1** | Vipps Recurring binder, tier-bytte med pro-rata, pause/skip/cancel-flyt, scheduler-jobber for fornyelse + expiration, smooth-paywall-finetuning, kvitteringer på e-post | 3 uker | Full self-service medlems-livsløp. |
| **V1.1** | Innholds-progresjon, sertifikat-PDF (`@react-pdf/renderer`), `membership_content_items` UI for kurs-hierarki | 2 uker | Online-skole bruker plattformen ende-til-ende. |
| **V2** | Discourse SSO + group-sync bridge, intern lett forum-fallback (`forum_*`-tabeller + storefront-CRUD), moderasjon i admin, geo-fence, tids-sperre | 4 uker | Community kan kjøres på enten Discourse eller intern forum. |
| **V2.1** | Discord-bot bridge, Slack-invitasjon, bridge-status-dashboard, Mux/Cloudflare-signerte video-URLer | 2 uker | Multi-channel community + sikkert video-tilbud. |
| **V3** | Donor-modul: kampanjer, donate-flyt (engangs + månedlig), donor-tavle, årlig tax-receipt batch + Skatteetaten-XML-generator | 3 uker | Non-profit kan ta i mot donasjoner og rapportere skattefradrag. |
| **V3.1** | Direkte Altinn-API-innsendelse, kvalifiserings-quizer, live-event-recordings tilbake i gating, fundraising-faddere | 3 uker | Full ende-til-ende skattefradrag-rapportering uten manuell upload. |

## Risiko + åpne valg

1. **Bypass av paywall via cache eller HTML-kilde.** Risiko: kunde lurer paywall ved å lese rå HTML i fronten. Tiltak: server-side body-split før rendering, aldri send full body til klient som ikke har tilgang. SDK-en får `visibleBodyHtml` (kuttet) + `paywallDecision` — aldri full body. Cache-key må inkludere tier-id så premium ikke får anon-svar lagt i cache.
2. **Geo-fence er svak (VPN, IP-spoofing).** Tiltak: bruk Cloudflare-headeren `cf-ipcountry` som primær (vanskeligere å forfalske enn rå IP), `geoip-lite` som fallback. Akseptert begrensning: ikke juridisk vanntett, men "rimelig innsats".
3. **PSP-divergens mellom Stripe og Vipps for trial og pro-rata.** Stripe gjør pro-rata native, Vipps krever manuell engangs-ordre. Tiltak: `tier-changes.ts` har provider-spesifikk logikk bak felles interface; pro-rata-beregning er server-side autoritativ uavhengig av PSP. Idempotency-log fanger dobbel-belastning.
4. **Skattefradrag-rapportering Norge — fødselsnummer-håndtering.** Skatteetaten krever fødselsnummer for innrapportering — sensitivt persondata. Tiltak: lagre kun SHA-256 hash + AES-kryptert siste 5 sifre i `donations.metadata`. Dekrypteres bare i batch-jobben, aldri logget. GDPR-DPA + samtykke ved donate. Krever juridisk gjennomgang før prod.
5. **Discourse SSO secret-håndtering.** Hver tenant har egen Discourse-instans med eget SSO-secret. Tiltak: lagre i `connector_secrets` (tenant-scopet, kryptert), ikke i `system_settings`. Webhook-validering med konstant-tids-sammenligning.
6. **Forum-spam.** Intern forum-fallback uten anti-spam blir misbrukt. Tiltak V2: rate-limit pr customer (post-velocity), captcha for first-post, OpenAI moderation-API på `body_md` før save. Auto-flag til `reported`-status ved hits.
7. **Discord-rate-limits.** Discord Bot API har skarp rate-limit (~50 req/s globalt). Ved tier-mass-update (kampanje slutter, alle taper VIP) kan vi nå limit. Tiltak: `community-bridge`-jobben kjører i kø med leaky-bucket, retry på 429 med `retry-after`-header.
8. **Tier-sortering vs feature-arv.** Bør premium-tier "arve" alle basic-features automatisk? Åpent valg. Anbefaling: nei — eksplisitte features pr tier (mindre overraskelser). UI hjelper med "kopier fra lavere tier"-knapp.
9. **Forum bygge selv vs kun Discourse.** Discourse SSO er primær (mindre vedlikehold), intern fallback er for små tenants som ikke vil drifte Discourse. Risiko: vi ender med to UI-flater å vedlikeholde. Tiltak: hold intern forum bevisst minimal (CRUD + likes + reports, ingen real-time, ingen rich editor).
10. **Sertifikat-PDF og navne-endring.** Snapshot av `recipient_name` i `membership_content_certificates` så sertifikat ikke endrer seg ved navne-bytte. UNIQUE på `(customer_id, content_id)` hindrer duplikater.

## Performance / skaleringsbudsjett

- **Latens-mål paywall-decision (`decideContentAccess`):** P50 < 8 ms, P95 < 25 ms. Cache-treff fra `SharedCache` direkte, cache-miss krever 1 join (memberships → tiers → tier_features) + ev. geoip-lookup (in-memory).
- **Latens-mål `gateAndRenderArticle`:** P50 < 30 ms, P95 < 80 ms (inkluderer body-split + sanitering).
- **Latens-mål entitlement-resolver:** P50 < 10 ms (cachet), P95 < 40 ms (cache-miss).
- **Throughput membership-create:** 50 req/s pr instance (PSP-binding er bottleneck — Stripe API ~25 ms RTT). Idempotency-log gjør retries trygge.
- **Throughput forum-post-lesing:** 500 req/s pr instance med `forum_threads_category_lastpost_idx`.
- **Throughput donations:** 100 req/s pr instance (Stripe Charge bottleneck).
- **Lagrings-vekst (worst-case prognose for største tabeller pr tenant pr år, antatt 100 000 medlemmer):**
  - `memberships`: ~100 000 rader ≈ 30 MB (statisk, oppdateres in-place).
  - `tier_changes`: 0.5 hendelser pr medlem pr år ≈ 50 000 rader ≈ 8 MB.
  - `membership_lifecycle_events`: 4 hendelser pr medlem pr år ≈ 400 000 rader ≈ 120 MB. Partisjoneres pr kvartal når > 5 mill rader.
  - `membership_content_progress`: 50 innhold pr medlem ≈ 5 mill rader ≈ 800 MB. Vurder TTL eller move-til-cold etter 2 år.
  - `forum_posts`: 10 posts pr aktiv medlem (10% engasjement) ≈ 100 000 rader ≈ 50 MB.
  - `donations`: 5 donasjoner pr donor (10% av medlemmer) ≈ 50 000 rader ≈ 15 MB.
  - `membership_psp_sync_log`: 3 entries pr medlemskaps-handling, ~250 000 rader ≈ 60 MB. TTL 18 mnd (regnskaps-krav).
- **Cache-strategi:** `SharedCache` med `CACHE_TRANSPORT=postgres-notify` for cross-instance invalidering. Keys: `entitlements:{tenantId}:{customerId}` (TTL 60 s), `paywall:{frontId}:{contentId}:{tierKey}` (TTL 300 s), `tiers:{tenantId}` (TTL 600 s, invalideres ved tier-CRUD).
- **Skattefradrag-batch-jobb:** kjører som scheduler-job 15. januar pr år. For 10 000 donorer × PDF-generering ≈ 30 min wall-clock på én worker. Parallell-kjøres ikke i V3 (rate-begrenset av PDF-renderer).
