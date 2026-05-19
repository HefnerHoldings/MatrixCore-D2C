// Task #820 — Live-shopping med ett-klikks-kjøp.
//
// `live_shows` er hode-tabellen: én rad per planlagt sending med slug,
// tittel, start/slutt, video-URL (HLS / YouTube / Vimeo embed) og en
// valgfri rabattkode som er aktiv kun under sending. `live_show_products`
// er produktoverlay-køen med `cueAt` (offset i sekunder fra start) som
// styrer når et produkt vises i strømmen. `live_show_events` er en flat
// audit-strøm av views, klikk på produktoverlay, ett-klikks-kjøp og
// fullføringer som brukes til den AI-genererte etter-show-rapporten.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, index, uniqueIndex, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const LIVE_SHOW_STATUSES = ["draft", "scheduled", "live", "ended", "archived"] as const;
export type LiveShowStatus = (typeof LIVE_SHOW_STATUSES)[number];

export const LIVE_SHOW_VIDEO_KINDS = ["hls", "youtube", "vimeo", "bambuser"] as const;
export type LiveShowVideoKind = (typeof LIVE_SHOW_VIDEO_KINDS)[number];

export const LIVE_SHOW_EVENT_KINDS = [
  "view",          // bruker åpnet /live/:slug
  "product_view",  // produktoverlay vist
  "product_click", // klikket på produktoverlay
  "buy_started",   // trigget ett-klikks-kjøp
  "buy_completed", // kjøp fullført (server-bekreftet)
  "heartbeat",     // periodisk ping fra åpen sending — brukes for live-deltakerteller
  "reaction",      // emoji-reaksjon fra seer (metadata.emoji)
  "chat",          // kort tekst-melding fra seer (metadata.text)
  // Task #2345 — verten/admin chatter tilbake til seerne under sendingen.
  // metadata: { text, hostName, pinned, hostUserId }. Vises tydelig som
  // verts-melding på storefront, og kan pinnes via `liveShows.pinnedHostMessageId`.
  "host_chat",
] as const;
export type LiveShowEventKind = (typeof LIVE_SHOW_EVENT_KINDS)[number];

export const liveShows = pgTable("live_shows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  videoKind: text("video_kind").notNull().default("hls"),
  videoUrl: text("video_url").notNull(),
  posterUrl: text("poster_url"),
  startAt: timestamp("start_at").notNull(),
  endAt: timestamp("end_at").notNull(),
  status: text("status").notNull().default("draft"),
  discountCode: text("discount_code"),
  // Etter-show-oppsummering generert av AI/jobb. JSON med `summary`,
  // `metrics` (views/clicks/buys/revenue) og `topProducts`.
  postShowSummary: jsonb("post_show_summary"),
  // Task #2345 — id-en til live_show_events-raden (kind=host_chat) som
  // for tiden er pinnet over chat-strømmen. NULL = ingen pinnet melding.
  pinnedHostMessageId: varchar("pinned_host_message_id"),
  // Task #2379 — kobling til Bambuser Live show. Når satt kan admin
  // pushe show-produkter til Bambuser One-to-Many via "Synk til
  // Bambuser"-knappen, og webhook-mottakeren kan attribuere innkomne
  // salgsevents til riktig MatrixCORE-show.
  bambuserShowId: text("bambuser_show_id"),
  // Task #2603 — Object-path til opplastet replay-klipp (mp4/mov), tagget
  // som kilde `live_shopping_clip` av `/api/admin/live-shopping/upload-url`.
  // Når satt: orphan-cleanup-jobben respekterer referansen, og storefront
  // kan vise klippet som on-demand-replay etter at sendingen er `ended`.
  replayVideoPath: text("replay_video_path"),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("live_shows_front_slug_uq").on(table.frontId, table.slug),
  index("live_shows_front_idx").on(table.frontId),
  index("live_shows_status_idx").on(table.status),
  index("live_shows_start_idx").on(table.startAt),
]);

export const insertLiveShowSchema = createInsertSchema(liveShows).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertLiveShow = z.infer<typeof insertLiveShowSchema>;
export type LiveShow = typeof liveShows.$inferSelect;

// Produktoverlay i timeline-sekvens. cueAtSec = sekunder fra startAt der
// overlayet skal dukke opp; durationSec = hvor lenge det blir liggende.
// productSlug peker mot eksisterende katalog — vi joiner i runtime.
export const liveShowProducts = pgTable("live_show_products", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  showId: varchar("show_id").notNull(),
  productId: varchar("product_id"),
  productSlug: text("product_slug").notNull(),
  productName: text("product_name").notNull(),
  priceMinor: integer("price_minor").notNull(),
  imageUrl: text("image_url"),
  cueAtSec: integer("cue_at_sec").notNull().default(0),
  durationSec: integer("duration_sec").notNull().default(60),
  pinned: boolean("pinned").notNull().default(false),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("live_show_products_show_idx").on(table.showId),
  index("live_show_products_show_cue_idx").on(table.showId, table.cueAtSec),
]);

export const insertLiveShowProductSchema = createInsertSchema(liveShowProducts).omit({
  id: true,
  createdAt: true,
});
export type InsertLiveShowProduct = z.infer<typeof insertLiveShowProductSchema>;
export type LiveShowProduct = typeof liveShowProducts.$inferSelect;

// Flat audit-strøm av brukerinteraksjoner. Brukes av etter-show-
// rapporten og kan også serveres til admin live-dashbordet under
// sendingen.
export const liveShowEvents = pgTable("live_show_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  showId: varchar("show_id").notNull(),
  frontId: varchar("front_id").notNull(),
  kind: text("kind").notNull(),
  productSlug: text("product_slug"),
  visitorId: varchar("visitor_id"),
  customerId: varchar("customer_id"),
  orderId: varchar("order_id"),
  amountMinor: integer("amount_minor"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("live_show_events_show_idx").on(table.showId),
  index("live_show_events_show_kind_idx").on(table.showId, table.kind),
  index("live_show_events_front_idx").on(table.frontId),
  index("live_show_events_created_idx").on(table.createdAt),
]);

export const insertLiveShowEventSchema = createInsertSchema(liveShowEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertLiveShowEvent = z.infer<typeof insertLiveShowEventSchema>;
export type LiveShowEvent = typeof liveShowEvents.$inferSelect;
