# I. Helpdesk + Live Chat (med Orb-handoff)

## Status pr. mai 2026

**Ikke startet.** Orb AI eksisterer som kunde-assistent (`server/services/lexi-orb/`, `client/src/features/lexi-orb/`, WS-kanal `/ws/orb-realtime`), men har ingen handoff til menneske og ingen ticket-modell. Resend inbound (`/api/webhooks/resend`), Twilio inbound (`/api/webhooks/twilio/sms`) og sosiale-medier-DM-er (Instagram, TikTok) er ikke koblet til en samlet innboks. `KundeserviceInnboks.tsx` finnes kun som mockup i `artifacts/mockup-sandbox/` — ingen produksjons-tabeller, ingen routes.

## Mål + verdi

Én innboks for alt som kommer inn av kundehenvendelser (e-post, SMS, web-chat, Instagram DM, TikTok DM) — med Orb som førstelinje (besvarer FAQ, slår opp ordre, foreslår tiltak), og automatisk handoff til menneske ved lav confidence, eskalert frustrasjon eller eksplisitt ønske. SLA-klokke som pauses utenfor åpningstid pr. tenant. Knowledge base som både kunder og Orb leser fra (delt artikkel-master med Article Hub). Verdien: kortere svartid, høyere first-contact-resolution, lavere bemanning pr. tenant, og målbar AI-deflection.

## Funksjoner

### I1. Multi-channel innboks (tickets)
- Kanaler: `email` (Resend inbound parsing av MIME + tråding via In-Reply-To/References), `sms` (Twilio inbound webhook), `web_chat` (egen WS-bro), `instagram_dm` (Meta Graph API webhook), `tiktok_dm` (TikTok Business Messages webhook).
- Hver inbound oppretter eller oppdaterer en `tickets`-rad og skriver en `ticket_messages`-rad. Tråding på kanal-spesifikk eksternal-id (e-post: `Message-ID`, IG/TT: `conversation_id`).
- Universal felter: `subject`, `status` (new/open/pending/solved/closed), `priority` (low/normal/high/urgent), `assignee_user_id`, `tenant_id`, `organization_id`, `brand_id`, `front_id`.
- Auto-tagger ved opprettelse (regel-basert + LLM-klassifikator: `order_issue`, `shipping`, `refund`, `subscription`, `pre_sale`, `complaint`, `other`).
- Kobling til `customers.id` via match på e-post/telefon/IG-handle (bruker `unifiedCustomerLookup` fra H-CDP når tilgjengelig, ellers deterministisk).
- Bulk-handlinger (assign, status, tag, slett spam) med audit-log.

### I2. Live-chat-widget med Orb førstelinje
- Embeddable JS (`/sdk/v1/chat-widget.js`) lastes fra storefront. Bruker `window.__MATRIXCORE__.adminBaseUrl` som backend.
- Åpner WS-tilkobling mot `/ws/orb-realtime` (samme bro som Orb i admin), men med `scope=storefront-chat` og `front_id` + `visitor_id` (cookie).
- Førstelinje: Orb svarer basert på `helpdesk_kb_articles` + ordre-kontekst (slår opp via session-token mot `/api/customer-portal/me`).
- Visning: floating bubble nederst-høyre, mobil = full-screen sheet. Tema arvet fra `theme.primaryColor`.
- Pre-chat-skjema (valgfritt pr. front): navn, e-post, ordre-nummer.
- Typing-indikator, lese-bekreftelse, vedlegg (bilde, opp til 5 MB pr. melding).

### I3. Orb-handoff til menneske
- Triggere:
  - `confidence < 0.55` på Orbs siste svar (Orb må returnere `confidence`-felt fra prompt-template `helpdesk_orb_reply`).
  - `frustration_score > 0.7` (sentiment-evaluator på siste 3 kunde-meldinger via `survey_evaluate_sentiment`-mønsteret, ny prompt `helpdesk_frustration_score`).
  - Eksplisitt: regex/intent-match på "snakk med menneske", "agent", "ekte person", "klage".
  - Manuell: kunde trykker "Be om menneske"-knapp.
- Handoff-flyt: Orb skriver siste linje "Jeg setter deg over til en kollega", oppretter `tickets`-rad med `handoff_reason`, sender push til ledige operatører (notification-bus), endrer ticket-status til `awaiting_agent`. SLA-klokken starter.
- Hvis ingen agent svarer innen `handoff_timeout_seconds` (default 90): fallback-melding "Vi er ikke tilgjengelig akkurat nå — vi svarer på e-post innen X timer."

### I4. Macros + svarmaler
- Pre-definerte tekst-fragmenter med variabel-substitusjon (`{{customer.firstName}}`, `{{order.number}}`, `{{order.trackingUrl}}`).
- Macros kan kjøre side-effekter: bytt status, legg til tag, opprett retur-sak, send ordre-spor-link.
- Snippets for kortere fri-tekst-bidder (insettes i editor).
- LLM-utkast (`helpdesk_reply_draft`-prompt): Orb foreslår svar basert på ticket-kontekst, agent godkjenner/endrer.

### I5. SLA-policy + eskalering
- Pr. tenant + valgfritt pr. brand/front: `first_response_minutes`, `resolution_minutes`, pr. priority.
- SLA-klokke pauses utenfor åpningstid (per-tenant `business_hours`-kalender med dag-vis intervaller + `holidays`-tabell).
- Når `first_response_due_at` nærmer seg (innen 15 % gjenværende): notification + visuell rødflagg + Orb-event (`ticket.sla_warning`).
- Eskaleringsregler: `if no response in X min → assign to user_id Y` / `→ change priority to high` / `→ ping Slack via webhook`.

### I6. Knowledge base (selvbetjenings-FAQ)
- Reuser Article Hub-tabellen `articles` (eksisterende), med `article_type='kb'` og `kb_category_id` (FK til ny `helpdesk_kb_categories`).
- Synlig på storefront under `/hjelp` (egen storefront-route, ikke admin).
- Søkbar via Search-engine (kategori G); embedding-indekserte for Orb retrieval (`helpdesk_orb_kb_index`).
- Versjonering + publiser/avpubliser. "Var dette nyttig?" (ja/nei) per artikkel.

## Datamodell

```ts
// shared/schema/helpdesk.ts
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, jsonb, index, uniqueIndex, real } from "drizzle-orm/pg-core";
import { tenants, organizations, brands } from "./multi-tenant";

export const tickets = pgTable("tickets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  organizationId: varchar("organization_id").references(() => organizations.id, { onDelete: "set null" }),
  brandId: varchar("brand_id").references(() => brands.id, { onDelete: "set null" }),
  frontId: varchar("front_id"),
  ticketNumber: integer("ticket_number").notNull(), // sekvensiell pr tenant
  subject: text("subject").notNull(),
  status: text("status").notNull().default("new"), // new|open|pending|awaiting_agent|solved|closed|spam
  priority: text("priority").notNull().default("normal"), // low|normal|high|urgent
  channel: text("channel").notNull(), // email|sms|web_chat|instagram_dm|tiktok_dm
  channelExternalId: text("channel_external_id"), // Message-ID, conv-id, twilio sid
  customerId: varchar("customer_id"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  contactHandle: text("contact_handle"), // IG/TT brukernavn
  assigneeUserId: varchar("assignee_user_id"),
  assignedAt: timestamp("assigned_at"),
  tags: text("tags").array().default(sql`'{}'::text[]`),
  intent: text("intent"), // order_issue|shipping|refund|subscription|pre_sale|complaint|other
  handoffReason: text("handoff_reason"), // low_confidence|frustration|explicit|manual|null
  orbConfidence: real("orb_confidence"),
  frustrationScore: real("frustration_score"),
  firstResponseDueAt: timestamp("first_response_due_at"),
  firstResponseAt: timestamp("first_response_at"),
  resolutionDueAt: timestamp("resolution_due_at"),
  resolvedAt: timestamp("resolved_at"),
  slaPausedAccumulatedMs: integer("sla_paused_accumulated_ms").notNull().default(0),
  slaPausedSince: timestamp("sla_paused_since"),
  satisfactionScore: integer("satisfaction_score"), // 1-5 (CSAT)
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("tickets_tenant_number_uq").on(t.tenantId, t.ticketNumber),
  index("tickets_tenant_status_idx").on(t.tenantId, t.status),
  index("tickets_assignee_idx").on(t.assigneeUserId, t.status),
  index("tickets_customer_idx").on(t.customerId),
  index("tickets_channel_external_idx").on(t.channel, t.channelExternalId),
  index("tickets_due_idx").on(t.firstResponseDueAt),
]);

export const ticketMessages = pgTable("ticket_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  ticketId: varchar("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  authorKind: text("author_kind").notNull(), // customer|agent|orb|system
  authorUserId: varchar("author_user_id"),
  bodyText: text("body_text").notNull(),
  bodyHtml: text("body_html"),
  attachments: jsonb("attachments").default(sql`'[]'::jsonb`),
  channelMessageId: text("channel_message_id"),
  isInternalNote: boolean("is_internal_note").notNull().default(false),
  orbMeta: jsonb("orb_meta"), // { confidence, kbArticleIds, model }
  sentAt: timestamp("sent_at").defaultNow().notNull(),
}, (t) => [
  index("ticket_messages_ticket_idx").on(t.ticketId, t.sentAt),
  index("ticket_messages_tenant_idx").on(t.tenantId),
  uniqueIndex("ticket_messages_channel_msg_uq").on(t.ticketId, t.channelMessageId),
]);

export const ticketChannels = pgTable("ticket_channels", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  brandId: varchar("brand_id").references(() => brands.id, { onDelete: "set null" }),
  kind: text("kind").notNull(), // email|sms|web_chat|instagram_dm|tiktok_dm
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  inboundAddress: text("inbound_address"), // support@brand.no eller IG-pageId
  config: jsonb("config").default(sql`'{}'::jsonb`),
  secretsRef: text("secrets_ref"), // env-prefix
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("ticket_channels_tenant_kind_addr_uq").on(t.tenantId, t.kind, t.inboundAddress),
  index("ticket_channels_tenant_idx").on(t.tenantId),
]);

export const ticketMacros = pgTable("ticket_macros", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  bodyTemplate: text("body_template").notNull(),
  actions: jsonb("actions").default(sql`'[]'::jsonb`), // [{type:"set_status", value:"solved"}, ...]
  isActive: boolean("is_active").notNull().default(true),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("ticket_macros_tenant_idx").on(t.tenantId, t.isActive),
]);

export const slaPolicies = pgTable("sla_policies", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  brandId: varchar("brand_id").references(() => brands.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  // { low: {firstResponseMin, resolutionMin}, normal:{}, high:{}, urgent:{} }
  targets: jsonb("targets").notNull(),
  pauseOutsideBusinessHours: boolean("pause_outside_business_hours").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("sla_policies_tenant_default_uq").on(t.tenantId).where(sql`is_default = true`),
  index("sla_policies_tenant_idx").on(t.tenantId),
]);

export const businessHours = pgTable("business_hours", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  timezone: text("timezone").notNull().default("Europe/Oslo"),
  // { mon:[{open:"09:00",close:"16:00"}], tue:[...], ... }
  weekly: jsonb("weekly").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("business_hours_tenant_uq").on(t.tenantId),
]);

export const businessHolidays = pgTable("business_holidays", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  date: text("date").notNull(), // YYYY-MM-DD
  label: text("label"),
}, (t) => [
  uniqueIndex("business_holidays_tenant_date_uq").on(t.tenantId, t.date),
]);

export const slaEscalationRules = pgTable("sla_escalation_rules", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  policyId: varchar("policy_id").notNull().references(() => slaPolicies.id, { onDelete: "cascade" }),
  triggerKind: text("trigger_kind").notNull(), // first_response_breach|resolution_breach|warning
  thresholdPct: integer("threshold_pct").notNull().default(85), // % av SLA brukt
  action: jsonb("action").notNull(), // {type:"reassign", userId} | {type:"raise_priority"} | {type:"slack_webhook", url}
  isActive: boolean("is_active").notNull().default(true),
}, (t) => [
  index("sla_escalation_rules_policy_idx").on(t.policyId),
]);

export const helpdeskKbCategories = pgTable("helpdesk_kb_categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  brandId: varchar("brand_id").references(() => brands.id, { onDelete: "set null" }),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  parentId: varchar("parent_id"),
  sortOrder: integer("sort_order").notNull().default(0),
  isVisible: boolean("is_visible").notNull().default(true),
}, (t) => [
  uniqueIndex("helpdesk_kb_categories_tenant_slug_uq").on(t.tenantId, t.slug),
]);

export const helpdeskKbFeedback = pgTable("helpdesk_kb_feedback", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  articleId: varchar("article_id").notNull(),
  visitorId: varchar("visitor_id"),
  helpful: boolean("helpful").notNull(),
  comment: text("comment"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("helpdesk_kb_feedback_article_idx").on(t.articleId, t.createdAt.desc()),
]);

export const helpdeskOrbKbIndex = pgTable("helpdesk_orb_kb_index", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  articleId: varchar("article_id").notNull(),
  chunkIdx: integer("chunk_idx").notNull(),
  chunkText: text("chunk_text").notNull(),
  embedding: text("embedding"), // pgvector kommer i V2; tekst-fallback inntil
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_orb_kb_index_article_chunk_uq").on(t.articleId, t.chunkIdx),
  index("helpdesk_orb_kb_index_tenant_idx").on(t.tenantId),
]);

export const helpdeskInboundIdempotency = pgTable("helpdesk_inbound_idempotency", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tenantId: varchar("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(),
  externalId: text("external_id").notNull(),
  ticketMessageId: varchar("ticket_message_id"),
  receivedAt: timestamp("received_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("helpdesk_inbound_idem_uq").on(t.tenantId, t.channel, t.externalId),
]);
```

## Kode-arkitektur

### Server

```
server/services/helpdesk/
  ticket-store.ts          // CRUD + sequential ticket_number pr tenant
  inbound-router.ts        // dispatcher: webhook → channel-adapter → ticket
  thread-resolver.ts       // tråding via Message-ID/References/external_id
  sla-clock.ts             // beregn first_response_due_at hensyn til business_hours
  sla-evaluator.ts         // cron-jobb: finn breaches, kjør escalation_rules
  business-hours.ts        // er-vi-åpne? + neste åpning
  macros.ts                // applyMacro (subst + side-effekter)
  kb-search.ts             // søk + Orb-retrieval
  orb-handoff.ts           // confidence/frustration evaluering, handoff-trigger
  channels/
    email-adapter.ts       // Resend inbound (MIME parse, attachments → object storage)
    sms-adapter.ts         // Twilio inbound + utgående reply
    web-chat-adapter.ts    // WS-bro mot /ws/orb-realtime scope=storefront-chat
    instagram-adapter.ts   // Meta Graph API webhook + send-API
    tiktok-adapter.ts      // TikTok Business Messages
```

```ts
// server/services/helpdesk/inbound-router.ts
export interface InboundEnvelope {
  tenantId: string;
  channelId: string;
  channel: "email" | "sms" | "web_chat" | "instagram_dm" | "tiktok_dm";
  externalId: string;
  inReplyTo?: string | null;
  fromContact: { email?: string; phone?: string; handle?: string; displayName?: string };
  subject?: string;
  bodyText: string;
  bodyHtml?: string;
  attachments?: { url: string; name: string; mimeType: string; sizeBytes: number }[];
  receivedAt: Date;
  raw: unknown;
}
export async function ingestInbound(env: InboundEnvelope): Promise<{ ticketId: string; messageId: string; created: boolean }>;
```

```ts
// server/services/helpdesk/sla-clock.ts
export interface SlaTargets { firstResponseMin: number; resolutionMin: number }
export async function computeDueAt(tenantId: string, fromUtc: Date, minutes: number, pauseOutsideHours: boolean): Promise<Date>;
export async function pauseSla(ticketId: string, atUtc: Date): Promise<void>;
export async function resumeSla(ticketId: string, atUtc: Date): Promise<void>;
export async function recomputeOnAgentReply(ticketId: string, agentReplyAt: Date): Promise<void>;
```

```ts
// server/services/helpdesk/orb-handoff.ts
export interface OrbReplyOutcome {
  reply: string;
  confidence: number; // 0..1
  kbArticleIds: string[];
  shouldHandoff: boolean;
  handoffReason?: "low_confidence" | "frustration" | "explicit" | "manual";
}
export async function generateOrbReply(args: {
  tenantId: string; ticketId: string; conversation: { role: "customer" | "orb" | "agent"; text: string }[];
  customerContext?: { customerId?: string; recentOrders?: string[] };
}): Promise<OrbReplyOutcome>;
export function detectExplicitHandoff(text: string): boolean;
export async function scoreFrustration(messages: string[]): Promise<number>;
```

```ts
// server/services/helpdesk/channels/email-adapter.ts
export interface EmailChannelAdapter {
  parseInbound(payload: unknown): Promise<InboundEnvelope>;
  sendReply(args: { ticketId: string; toEmail: string; subject: string; bodyHtml: string; inReplyTo?: string }): Promise<{ messageId: string }>;
}
```

### Routes

```
server/routes/
  admin-helpdesk-tickets.ts          // /api/admin/helpdesk/tickets/*
  admin-helpdesk-channels.ts         // /api/admin/helpdesk/channels/*
  admin-helpdesk-macros.ts           // /api/admin/helpdesk/macros/*
  admin-helpdesk-sla.ts              // /api/admin/helpdesk/sla/*
  admin-helpdesk-kb.ts               // /api/admin/helpdesk/kb/*
  webhooks-helpdesk-inbound.ts       // /api/webhooks/helpdesk/{email,sms,instagram,tiktok}
  storefront-helpdesk-chat.ts        // /api/storefront/v1/chat/*
  storefront-helpdesk-kb.ts          // /api/storefront/v1/kb/*
```

### Scheduler

```
server/scheduler/helpdesk-jobs.ts
  - sla_breach_scan (hvert minutt): finn tickets med firstResponseDueAt < now AND firstResponseAt IS NULL
  - sla_warning_scan (hvert 5. min): finn 85%-warnings
  - kb_reindex (nattlig): chunk + embed nye/endrede KB-artikler → helpdeskOrbKbIndex
  - business_hours_resume (hvert minutt): resume SLA på tickets paused når åpningstid starter
```

### Klient

```
client/src/pages/admin/_shell/kundeservice/
  Innboks.tsx                        // /admin/kundeservice/innboks
  TicketDetalj.tsx                   // /admin/kundeservice/innboks/:id
  Macros.tsx                         // /admin/kundeservice/macros
  Kanaler.tsx                        // /admin/kundeservice/kanaler
  SLA.tsx                            // /admin/kundeservice/sla
  Aapningstider.tsx                  // /admin/kundeservice/aapningstider
  KunnskapsBase.tsx                  // /admin/kundeservice/kunnskap
client/src/components/admin/helpdesk/
  TicketList.tsx
  TicketComposer.tsx                 // editor m/ macros, snippets, vedlegg, intern-note-toggle
  TicketSidebar.tsx                  // kunde-360 (gjenbruker H-CDP), ordre-liste, intent
  SlaBadge.tsx                       // pauset/grønn/gul/rød
  OrbDraftPanel.tsx                  // Orb-foreslått svar + "godta/endre"
  HandoffBanner.tsx                  // viser hvorfor Orb ga over
  ChannelStatusPill.tsx
client/src/features/chat-widget/
  index.ts                           // bygg → public/sdk/v1/chat-widget.js
  ChatBubble.tsx
  ChatPanel.tsx
  useChatSocket.ts
```

## API-endepunkter

### Admin (`/api/admin/helpdesk/*`)

| Metode | Path | Request | Response |
|---|---|---|---|
| GET | `/tickets` | `?status&assignee&channel&q&page` | `{ tickets:[...], total }` |
| GET | `/tickets/:id` | — | `{ ticket, messages, customer, orders }` |
| POST | `/tickets/:id/reply` | `{ bodyText, bodyHtml?, isInternalNote?, attachments?, applyMacroId? }` | `{ messageId }` |
| PATCH | `/tickets/:id` | `{ status?, priority?, assigneeUserId?, tags?, intent? }` | `{ ticket }` |
| POST | `/tickets/:id/handoff` | `{ reason }` | `{ ticket }` |
| POST | `/tickets/:id/orb-draft` | — | `{ reply, confidence, kbArticleIds }` |
| GET | `/macros` | — | `{ macros:[...] }` |
| POST | `/macros` | `{ name, bodyTemplate, actions }` | `{ macro }` |
| PUT | `/macros/:id` | macro-body | `{ macro }` |
| GET | `/channels` | — | `{ channels:[...] }` |
| POST | `/channels` | `{ kind, name, inboundAddress, config }` | `{ channel }` |
| GET | `/sla/policies` | — | `{ policies, defaultId }` |
| POST | `/sla/policies` | policy-body | `{ policy }` |
| GET | `/business-hours` | — | `{ weekly, timezone, holidays }` |
| PUT | `/business-hours` | `{ weekly, timezone }` | `{ ok:true }` |
| GET | `/kb/articles` | `?categoryId&q&status` | `{ articles }` |
| POST | `/kb/articles` | `{ title, bodyMarkdown, categoryId, status }` | `{ article }` |
| POST | `/kb/reindex` | `{ articleId? }` | `{ chunksIndexed }` |

### Webhooks (inbound)

| Metode | Path | Beskrivelse |
|---|---|---|
| POST | `/api/webhooks/helpdesk/email/:channelId` | Resend inbound (HMAC `RESEND_WEBHOOK_SECRET`) |
| POST | `/api/webhooks/helpdesk/sms/:channelId` | Twilio inbound (X-Twilio-Signature) |
| POST | `/api/webhooks/helpdesk/instagram/:channelId` | Meta Graph (X-Hub-Signature-256) |
| POST | `/api/webhooks/helpdesk/tiktok/:channelId` | TikTok Business Messaging signature |

### Storefront / public (`/api/storefront/v1/*`)

| Metode | Path | Request | Response |
|---|---|---|---|
| POST | `/chat/sessions` | `{ visitorId?, customerToken?, prechat? }` | `{ sessionId, wsUrl, orbEnabled }` |
| POST | `/chat/messages` | `{ sessionId, bodyText, attachments? }` | `{ messageId }` |
| GET | `/chat/transcript/:sessionId` | — | `{ messages }` |
| WS | `/ws/orb-realtime?scope=storefront-chat&sessionId=...` | duplex | events: `orb.typing`, `orb.message`, `agent.message`, `handoff`, `sla.warning` |
| GET | `/kb/categories` | — | `{ categories }` |
| GET | `/kb/articles` | `?categoryId&q&page` | `{ articles, total }` |
| GET | `/kb/articles/:slug` | — | `{ article, related }` |
| POST | `/kb/articles/:slug/feedback` | `{ helpful, comment? }` | `{ ok:true }` |

Alle muterende public-kall aksepterer `Idempotency-Key` (deduper på `(frontId, key)`).

## UI-overflater

- **`/admin/kundeservice/innboks`** — tre-kolonne: filter-/kø-liste til venstre, ticket-tråd i midten, kunde-sidebar høyre. Topp-bar med "Mine åpne", "Ulest", "SLA-fare". Bulk-bar dukker opp ved seleksjon.
- **`/admin/kundeservice/innboks/:id`** — full ticket-tråd. `TicketComposer` med macros-meny (slash-kommando `/`), Orb-draft-panel kollapsbart over editoren, vedlegg-uploader. `HandoffBanner` på toppen viser handoff-årsak. Sidebar = `TicketSidebar` (kunde-360 fra H-CDP, siste 5 ordre, abo-status, RFM-badge).
- **`/admin/kundeservice/macros`** — tabell med navn/utløsere/kjørt-antall. Detaljskuff: editor (text-template) + visuell action-bygger.
- **`/admin/kundeservice/kanaler`** — kort pr. kanal (email/SMS/IG/TT/web-chat) med status-pille (active/pending_setup/error). Klikk = wizard (avhengig av kanal: domene-DNS for email-adresse, OAuth for IG/TT).
- **`/admin/kundeservice/sla`** — policy-liste + policy-editor med matrise (low/normal/high/urgent × first-response/resolution).
- **`/admin/kundeservice/aapningstider`** — uke-grid (drag-select intervaller) + ferie-tabell + tidssone-velger.
- **`/admin/kundeservice/kunnskap`** — Article Hub-variant filtrert på `article_type='kb'`. Legger til kategori-tre, "Foreslått av Orb"-fane (artikler Orb ofte siterer), "Mangler artikkel om"-fane (no-results-søk fra storefront-KB).
- **Storefront `/hjelp`** — kategori-grid, søkefelt (Search-engine), artikkel-side med "Var dette nyttig?".
- **Storefront chat-widget** — bubble nederst-høyre, kollapserbar; mobil = bottom-sheet; knapp "Be om menneske".

## Avhengigheter

- **Kategori A (BaaS)**: webhook-rammeverket for inbound-routing, idempotency-middleware, signering.
- **Kategori G (Søk)**: KB-søk indekseres samme vei; trigram-fallback for kort-spørringer.
- **Kategori H (CDP)**: `unifiedCustomerLookup` for å koble inbound på rett `customers.id`; sidebar leser Unified Profile + predictions (churn-flag = ekstra rød-flagg).
- **Article Hub** (eksisterende): `articles`-tabellen med `article_type='kb'`.
- **Orb-realtime** (`/ws/orb-realtime`, `server/api-public/realtime/`): chat-widget snakker samme bro.
- **Notifikasjoner** (`server/services/notifications/`): SLA-warnings, ny ticket assigned.
- **Object storage** (`server/replit_integrations/object_storage/`): vedlegg-lagring.
- **Eksterne**: Resend (allerede), Twilio (allerede), Meta Graph API (NY — `instagram_basic` + `instagram_manage_messages` scope), TikTok Business Messaging (NY).
- **NPM**: `mailparser` (MIME → struktur), `dompurify`/`isomorphic-dompurify` (sanitize bodyHtml), `franc` (språk-deteksjon for Orb-prompt-valg). Ingen tunge ML-libs i MVP — gjenbruker `openai`/`@anthropic-ai/sdk` som finnes.

## Sprint 0

### S0-1 — Drizzle-skjema + migrasjon (2 dager)
**Beskrivelse:** Lag `shared/schema/helpdesk.ts` med alle tabellene over. Registrer i `shared/schema/index.ts`. Kjør `npm run db:push -- --force`.
**Akseptanse:**
- Alle 11 tabeller eksisterer i DB med tenant_id-FK på alle.
- `npm run db:check-drift` returnerer 0 (ingen drop).
- `tickets_tenant_number_uq` håndhever sekvensiell ticket-nummer pr tenant.
- TypeScript-typer eksportert (`Ticket`, `TicketMessage`, `InsertTicket` osv.).

**Filer:** `shared/schema/helpdesk.ts`, `shared/schema/index.ts`.

### S0-2 — Inbound-router + Resend email-adapter (3 dager)
**Beskrivelse:** Implementer `inbound-router.ts` + `email-adapter.ts`. Webhook-route `/api/webhooks/helpdesk/email/:channelId` med HMAC-verifikasjon. MIME-parsing via `mailparser`. Tråding via `In-Reply-To`/`References` → `tickets.channelExternalId`. Idempotens via `helpdeskInboundIdempotency`.
**Akseptanse:**
- POST av sample Resend-payload → `tickets`-rad opprettes.
- Andre payload med samme `Message-ID` → ingen duplikat (idempotens).
- Reply (med `In-Reply-To`) til eksisterende ticket → ny `ticket_messages`-rad på samme ticket.
- Vedlegg lagres i object storage og refereres i `attachments`.
- Audit-log skrives.

**Filer:** `server/services/helpdesk/inbound-router.ts`, `server/services/helpdesk/channels/email-adapter.ts`, `server/services/helpdesk/thread-resolver.ts`, `server/routes/webhooks-helpdesk-inbound.ts`.

### S0-3 — Tickets admin-API + minimal innboks-UI (3 dager)
**Beskrivelse:** Implementer `admin-helpdesk-tickets.ts` (GET liste, GET detalj, POST reply, PATCH status). Tre-kolonne `Innboks.tsx` + `TicketDetalj.tsx` med basic composer (uten macros/Orb).
**Akseptanse:**
- `/admin/kundeservice/innboks` lister tickets med tenant-scope filter.
- Klikk på ticket → detalj med tråd.
- Reply-knapp sender `agent`-melding og oppretter utgående via `email-adapter.sendReply`.
- Status-bytte oppdaterer `tickets.status` + audit-log.
- Tenant-scope respektert (operator ser kun egen tenants tickets).

**Filer:** `server/routes/admin-helpdesk-tickets.ts`, `server/services/helpdesk/ticket-store.ts`, `client/src/pages/admin/_shell/kundeservice/Innboks.tsx`, `client/src/pages/admin/_shell/kundeservice/TicketDetalj.tsx`, `client/src/components/admin/helpdesk/{TicketList,TicketComposer,TicketSidebar}.tsx`.

### S0-4 — Twilio SMS inbound + outbound (1 dag)
**Beskrivelse:** SMS-adapter som gjenbruker eksisterende Twilio-klient. Inbound webhook → samme `inbound-router`. Outbound: utgående SMS ved agent-reply når `tickets.channel='sms'`.
**Akseptanse:**
- POST av Twilio-signert payload → `tickets`-rad m/ `channel='sms'`.
- Agent-reply på SMS-ticket sender Twilio-melding.
- Match på telefon → `customers.id` der mulig.
- Twilio status-callback registrerer `delivered/failed`.

**Filer:** `server/services/helpdesk/channels/sms-adapter.ts`, `server/routes/webhooks-helpdesk-inbound.ts` (sms-handler).

### S0-5 — SLA-klokke + business-hours (2 dager)
**Beskrivelse:** `sla-clock.ts` + `business-hours.ts`. Default policy seedes pr. ny tenant. Pause/resume basert på åpningstider. Cron `sla_breach_scan` hvert minutt.
**Akseptanse:**
- Ny ticket utenfor åpningstid → `firstResponseDueAt` regnes fra neste åpning.
- `slaPausedAccumulatedMs` økes mens stengt og fryser SLA-display.
- Cron skriver `ticket.sla_warning`-event på `orbEventBus` ved 85 % brukt.
- Agent-reply setter `firstResponseAt` og stopper warning-cron for ticket.
- Helligdag i `business_holidays` regnes som stengt.

**Filer:** `server/services/helpdesk/sla-clock.ts`, `server/services/helpdesk/business-hours.ts`, `server/services/helpdesk/sla-evaluator.ts`, `server/scheduler/helpdesk-jobs.ts`.

### S0-6 — Orb-handoff MVP (2 dager)
**Beskrivelse:** Ny prompt-key `helpdesk_orb_reply` (returnerer `{reply, confidence, kbArticleIds}`) + `helpdesk_frustration_score` i `ai-prompts-store.ts`. `orb-handoff.ts` med trigger-logikk. Manuell `POST /tickets/:id/handoff` route.
**Akseptanse:**
- Orb-svar med `confidence < 0.55` → `tickets.status='awaiting_agent'`, `handoffReason='low_confidence'`.
- Tekst-match "snakk med menneske" → handoff `explicit`.
- Frustration-score > 0.7 → handoff `frustration`.
- `OrbDraftPanel` viser foreslått svar med confidence-pille.
- Audit-log skriver hvilken trigger som slo til.

**Filer:** `server/services/helpdesk/orb-handoff.ts`, `server/services/ai-prompts-store.ts` (legg til 2 nye seed-templates), `client/src/components/admin/helpdesk/{OrbDraftPanel,HandoffBanner}.tsx`.

### S0-7 — Web-chat-widget MVP (3 dager)
**Beskrivelse:** Embeddable widget bygget som standalone bundle. Snakker via `/ws/orb-realtime?scope=storefront-chat`. Storefront-route `/api/storefront/v1/chat/sessions` + `/messages`.
**Akseptanse:**
- `<script src="/sdk/v1/chat-widget.js" data-front="royal-tan"></script>` på storefront laster bubble.
- Klikk åpner panel; melding sendes via WS og lagres i `tickets`+`ticket_messages`.
- Orb svarer i sanntid; admin ser tråden i innboksen samtidig.
- Vis "agent skriver" når en agent skriver i admin-composeren.

**Filer:** `client/src/features/chat-widget/*`, `server/routes/storefront-helpdesk-chat.ts`, `server/api-public/realtime/helpdesk-chat-bridge.ts`.

### S0-8 — Macros + KB-søk fra storefront (2 dager)
**Beskrivelse:** `macros.ts` (subst + actions). KB-søk via Search-engine (G), fallback ILIKE. Storefront `/hjelp`-route + chat-widgets "Foreslåtte artikler".
**Akseptanse:**
- Slash-kommando `/macro` i composer fyller bodyText med substituert mal.
- Macro-action `set_status:solved` endrer ticket-status etter sending.
- `/api/storefront/v1/kb/articles?q=` returnerer treff.
- Chat-widget viser topp 3 KB-treff før Orb svarer på relevante spørsmål.
- "Var dette nyttig?"-svar lagres i `helpdesk_kb_feedback`.

**Filer:** `server/services/helpdesk/macros.ts`, `server/services/helpdesk/kb-search.ts`, `server/routes/storefront-helpdesk-kb.ts`, `client/src/components/admin/helpdesk/MacroPicker.tsx`.

## Milepæler

| Milepæl | Innhold | Estimat |
|---|---|---|
| **MVP** | Email + SMS inbound, admin-innboks, agent-reply, basic SLA, Orb-draft (uten auto-handoff) | 4 uker |
| **V1** | Auto-handoff (confidence + frustration + explicit), business-hours-pause, macros, KB + storefront `/hjelp`, web-chat-widget | 5 uker |
| **V1.1** | Eskaleringsregler, intent-klassifikator, CSAT post-resolve, vedlegg-håndtering, Slack-bridge | 2 uker |
| **V2** | Instagram DM via Meta Graph + TikTok DM-adapter, multi-brand kanal-routing, KB-embedding-retrieval (pgvector) | 4 uker |
| **V2.1** | LLM-utkast på alle kanaler, auto-tagging, kategori-anbefaling, "Mangler artikkel"-rapport | 2 uker |
| **V3** | Multi-språk Orb, voice-channel (Twilio Voice → Whisper + Orb), proactive-chat (exit-intent → Orb tilbyr hjelp) | 5 uker |

## Risiko + åpne valg

1. **Meta/TikTok API-godkjenning**: Begge krever app-review (`instagram_manage_messages`, TikTok Business Messaging access). *Tiltak:* Start review tidlig i V2; fall tilbake til "kun email/sms/web-chat" hvis blokkert. Mock-adapter for dev.
2. **Orb-confidence-kalibrering**: Modell-rapportert confidence er ikke alltid riktig signal. *Tiltak:* Logg `confidence` + `agent_overrode` i `ticket_messages.orbMeta`; juster terskel etter 1000 sample. Mulig erstatning: ensemble av confidence + frustration + intent-uncertainty.
3. **SLA-pause utenfor åpningstid med tids-soner**: Tenant kan ha team i flere soner. *Tiltak:* MVP = én tidssone pr. tenant. V2 = pr-team-kalender.
4. **Multi-tenant epost-domener**: Hver tenant trenger egen `support@<deres>.no`. *Tiltak:* MVP = sub-adressering `tenant-slug+routing@helpdesk.matrixcore.app`; V1 = SPF/DKIM/Resend domain-onboarding pr. tenant.
5. **Spam og trolling i web-chat**: Visitor-id er cookie og enkelt å resette. *Tiltak:* Rate-limit pr IP, hCaptcha-fallback ved >5 nye sesjoner pr 10 min, automatisk markering som spam når ord/regex matcher.
6. **PII i ticket-tråder**: Vedlegg kan inneholde personnummer, kortnummer. *Tiltak:* Server-side redaction (regex pre-store), `audit_logs` pr aksess, GDPR-DSR slett-flow må slette tickets + messages + vedlegg + idempotency-rader.
7. **WS-skalering**: `/ws/orb-realtime` kan bli flaskehals. *Tiltak:* Allerede backed av `paymentEventBus`-mønster med `CACHE_TRANSPORT=postgres-notify`; legg chat-events på samme bro. Sticky-session unødvendig fordi state holdes i Postgres.
8. **KB-embedding ved skala**: 10k artikler × snitt 8 chunks = 80k embeddings. *Tiltak:* MVP = tekst-fallback + trigram. V2 = pgvector-extension (allerede Postgres). Reindex inkrementell på `articles.updatedAt`.

## Performance/skaleringsbudsjett

**Latens-mål (P50/P95):**
- `GET /admin/helpdesk/tickets` (paginert): P50 80 ms / P95 250 ms ved 100k tickets.
- `POST /admin/helpdesk/tickets/:id/reply`: P50 200 ms / P95 600 ms (uten utgående email-sending; Resend kjøres i bakgrunnsjobb).
- Webhook inbound (`/api/webhooks/helpdesk/email`): P50 150 ms / P95 400 ms — må svare 200 OK før vi gjør tunge ting (push til job-kø).
- WS-roundtrip kunde→Orb→kunde: P50 1.2 s / P95 3.5 s (LLM-tid dominerer).
- KB-søk (storefront): P50 60 ms / P95 200 ms.

**Throughput-mål:**
- 50 inbound webhooks / sekund pr instans (4-core node).
- 500 samtidige chat-sesjoner pr WS-instans.
- SLA-cron skanner 1M aktive tickets på <30 s ved indeks `tickets_due_idx`.

**Lagringsvekst (estimat ved 100 tenants, snitt-tenant 500 tickets/mnd, 6 messages/ticket, 1.5 KB/message):**
- `tickets`: 100 × 500 × 12 = 600k rader/år (~120 MB).
- `ticket_messages`: 600k × 6 = 3.6M rader/år (~5.4 GB inkl. body, JSONB attachments-pekere).
- `helpdesk_inbound_idempotency`: ~3M rader/år; 90-dagers TTL-cleanup-jobb.
- `helpdesk_orb_kb_index`: ~80k rader stabil.
- `helpdesk_kb_feedback`: ~50k rader/år.
- Object storage (vedlegg): anta 30 % av messages har 1 vedlegg snitt 200 KB → ~200 GB/år.

**Indeks-strategi:** Partisjonering av `ticket_messages` pr. måned vurderes når tabellen passerer 50M rader. SLA-cron-spørringer dekkes av `tickets_due_idx` (partial: `WHERE first_response_at IS NULL`). Hot path `tickets_tenant_status_idx` matcher innboks-default-spørring.
